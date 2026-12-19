package com.azam.blocker

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager

/**
 * Proximity sensor next to the front camera, for the rak'ah counter: when the head or chest
 * comes close during sujud it reports "near". Works with optical sensors and with ultrasonic
 * "virtual" ones (e.g. Elliptic Labs on Xiaomi). Only a distance number is read; no camera.
 */
internal class AzamProximitySensor(
  context: Context,
  private val onChange: (distance: Float, maxRange: Float, near: Boolean) -> Unit,
) : SensorEventListener {
  private val manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val sensor: Sensor? = manager.getDefaultSensor(Sensor.TYPE_PROXIMITY, true)
    ?: manager.getDefaultSensor(Sensor.TYPE_PROXIMITY)
  private var running = false

  fun start(): Boolean {
    val target = sensor ?: return false
    if (running) return true
    running = manager.registerListener(this, target, SensorManager.SENSOR_DELAY_GAME)
    return running
  }

  fun stop() {
    if (!running) return
    manager.unregisterListener(this)
    running = false
  }

  override fun onSensorChanged(event: SensorEvent) {
    val target = sensor ?: return
    val distance = event.values.firstOrNull() ?: return
    onChange(distance, ProximityRule.range(target.maximumRange), ProximityRule.isNear(distance, target.maximumRange))
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}

/**
 * The near/far rule, free of Android classes so it can be unit-tested. It is the one Android
 * itself uses to blank the screen in a call (DisplayPowerController): near = closer than 5 cm,
 * or than the sensor's whole range when that is shorter.
 *
 * Most sensors are binary, 0 (near) or their max range (far), and read the same as before. The
 * old "anything below the max range" differed for a sensor that reports real centimetres: with
 * a 10 cm range it called 8 cm "near", so something merely above the phone counted as a head
 * on the mat. An error value below zero was "near" as well.
 */
internal object ProximityRule {
  const val TYPICAL_CM = 5f

  /** The sensor's range, or the typical one when the driver reports none. */
  fun range(maximumRange: Float): Float = if (maximumRange > 0f) maximumRange else TYPICAL_CM

  fun isNear(distance: Float, maximumRange: Float): Boolean =
    distance >= 0f && distance < minOf(range(maximumRange), TYPICAL_CM)
}
