package com.azam.blocker

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.sqrt

/**
 * Fast, smooth compass heading for the Qibla screen.
 *
 * expo-location's heading uses SENSOR_DELAY_NORMAL (~5 Hz) and only reports changes larger
 * than ~2°, which feels laggy. This reads Android's fused rotation-vector sensor at GAME rate
 * (~50 Hz), converts it to a true-north heading and emits at most ~30 events per second.
 *
 * The heading follows the top edge of the phone when it lies flat and the back camera when
 * it is held upright, blending between the two, so tilting the phone does not flip the needle.
 */
class AzamHeadingSensor(
  context: Context,
  private val emit: (heading: Double, accuracy: Int) -> Unit,
) : SensorEventListener {
  private val manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val rotation = FloatArray(9)
  private val gravity = FloatArray(3)
  private val geomagnetic = FloatArray(3)
  private var hasGravity = false
  private var hasMagnet = false
  private var declination = 0f
  private var accuracy = SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM
  private var lastEmitAt = 0L
  private var lastHeading = Double.NaN
  private val registered = mutableListOf<Sensor>()

  /** Returns false when the phone has no usable compass sensors. */
  fun start(latitude: Double?, longitude: Double?): Boolean {
    stop()
    if (latitude != null && longitude != null) {
      declination = runCatching {
        GeomagneticField(latitude.toFloat(), longitude.toFloat(), 0f, System.currentTimeMillis()).declination
      }.getOrDefault(0f)
    }
    val vector = manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
      ?: manager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR)
    if (vector != null) {
      manager.registerListener(this, vector, SensorManager.SENSOR_DELAY_GAME)
      registered += vector
      return true
    }
    // Old phones without a fused sensor: accelerometer + magnetometer.
    val accel = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) ?: return false
    val magnet = manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) ?: return false
    manager.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME)
    manager.registerListener(this, magnet, SensorManager.SENSOR_DELAY_GAME)
    registered += accel
    registered += magnet
    return true
  }

  fun stop() {
    if (registered.isNotEmpty()) manager.unregisterListener(this)
    registered.clear()
    hasGravity = false
    hasMagnet = false
    lastHeading = Double.NaN
  }

  override fun onAccuracyChanged(sensor: Sensor?, value: Int) {
    if (sensor?.type == Sensor.TYPE_MAGNETIC_FIELD || sensor?.type == Sensor.TYPE_ROTATION_VECTOR ||
      sensor?.type == Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) accuracy = value
  }

  override fun onSensorChanged(event: SensorEvent) {
    when (event.sensor.type) {
      Sensor.TYPE_ROTATION_VECTOR, Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR -> {
        SensorManager.getRotationMatrixFromVector(rotation, event.values)
        // Some devices report the accuracy only through the vector's 5th value (radians).
        if (event.values.size > 4 && event.values[4] >= 0f) {
          val radians = event.values[4]
          accuracy = when {
            radians < 0.18f -> SensorManager.SENSOR_STATUS_ACCURACY_HIGH
            radians < 0.4f -> SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM
            else -> SensorManager.SENSOR_STATUS_ACCURACY_LOW
          }
        }
      }
      Sensor.TYPE_ACCELEROMETER -> { System.arraycopy(event.values, 0, gravity, 0, 3); hasGravity = true; return }
      Sensor.TYPE_MAGNETIC_FIELD -> {
        System.arraycopy(event.values, 0, geomagnetic, 0, 3); hasMagnet = true
        if (!hasGravity || !SensorManager.getRotationMatrix(rotation, null, gravity, geomagnetic)) return
      }
      else -> return
    }
    val now = SystemClock.elapsedRealtime()
    if (now - lastEmitAt < EMIT_INTERVAL_MS) return
    val heading = headingFrom(rotation)
    if (heading.isNaN()) return
    val trueHeading = ((heading + declination) % 360.0 + 360.0) % 360.0
    if (!lastHeading.isNaN() && angleDistance(trueHeading, lastHeading) < MIN_CHANGE_DEG) return
    lastEmitAt = now
    lastHeading = trueHeading
    emit(trueHeading, accuracy)
  }

  private fun headingFrom(r: FloatArray): Double {
    // World frame: X east, Y north, Z up. Column 1 = device Y axis (top edge),
    // column 2 = device Z axis (out of the screen); -Z points out of the back camera.
    val topEast = r[1].toDouble(); val topNorth = r[4].toDouble(); val topUp = r[7].toDouble()
    val backEast = -r[2].toDouble(); val backNorth = -r[5].toDouble()
    // 0 when flat, 1 when upright: how vertical the phone's top edge is.
    val upright = (abs(topUp) - 0.55).coerceIn(0.0, 0.35) / 0.35
    val east = topEast * (1 - upright) + backEast * upright
    val north = topNorth * (1 - upright) + backNorth * upright
    if (sqrt(east * east + north * north) < 1e-3) return Double.NaN
    return Math.toDegrees(atan2(east, north))
  }

  private fun angleDistance(a: Double, b: Double): Double {
    val d = abs(a - b) % 360.0
    return if (d > 180.0) 360.0 - d else d
  }

  companion object {
    private const val EMIT_INTERVAL_MS = 30L
    private const val MIN_CHANGE_DEG = 0.25
  }
}
