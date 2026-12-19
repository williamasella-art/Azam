package com.azam.blocker

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.util.Range
import java.nio.ByteBuffer

/**
 * Light meter from the front camera, for the rak'ah counter on phones whose ambient light sensor
 * sees nothing (one Xiaomi 11T reads 0 lux all day, even for its own auto-brightness).
 *
 * The camera runs at its smallest size and a low frame rate with auto exposure. Each frame gives
 * one number, its average brightness, and with the exposure the camera chose for it that becomes
 * an estimate of the light reaching the phone. No frame is kept, saved or sent: every image is
 * closed as soon as its average is taken.
 */
internal class AzamCameraLight(
  private val context: Context,
  private val onLux: (Double) -> Unit,
  private val onError: (String) -> Unit,
) {
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var reader: ImageReader? = null
  @Volatile private var luma = -1.0
  @Volatile private var running = false
  private var lastEmit = 0L
  private var aperture = CameraLightRule.TYPICAL_APERTURE

  fun start(): Boolean {
    if (running) return true
    if (context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return false
    val manager = context.getSystemService(CameraManager::class.java) ?: return false
    return try {
      val id = frontCameraId(manager) ?: return false
      val chars = manager.getCameraCharacteristics(id)
      val map = chars.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return false
      val sizes = map.getOutputSizes(ImageFormat.YUV_420_888)?.map { it.width to it.height }.orEmpty()
      val size = CameraLightRule.pickSize(sizes) ?: return false
      aperture = chars.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)?.firstOrNull() ?: CameraLightRule.TYPICAL_APERTURE
      val fps = CameraLightRule.pickFps(chars.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.map { it.lower to it.upper }.orEmpty())
      val worker = HandlerThread("AzamCameraLight").also { it.start() }
      val workerHandler = Handler(worker.looper)
      thread = worker
      handler = workerHandler
      val imageReader = ImageReader.newInstance(size.first, size.second, ImageFormat.YUV_420_888, 2)
      imageReader.setOnImageAvailableListener({ source ->
        val image = try { source.acquireLatestImage() } catch (_: IllegalStateException) { null } ?: return@setOnImageAvailableListener
        try {
          val plane = image.planes[0]
          luma = CameraLightRule.meanLuma(plane.buffer, image.width, image.height, plane.rowStride, plane.pixelStride)
        } finally {
          image.close()
        }
      }, workerHandler)
      reader = imageReader
      running = true
      manager.openCamera(id, object : CameraDevice.StateCallback() {
        override fun onOpened(camera: CameraDevice) {
          if (!running) { camera.close(); return }
          device = camera
          openSession(camera, imageReader, fps, workerHandler)
        }
        override fun onDisconnected(camera: CameraDevice) { camera.close(); fail("disconnected") }
        override fun onError(camera: CameraDevice, error: Int) { camera.close(); fail("error $error") }
      }, workerHandler)
      true
    } catch (e: Exception) {
      // SecurityException (permission taken back), CameraAccessException (camera busy or disabled).
      Log.w(TAG, "Camera light meter could not start: ${e.message}")
      stop()
      false
    }
  }

  fun stop() {
    running = false
    luma = -1.0
    val oldSession = session
    val oldDevice = device
    val oldReader = reader
    val oldThread = thread
    val oldHandler = handler
    session = null; device = null; reader = null; thread = null; handler = null
    val close = Runnable {
      try { oldSession?.close() } catch (_: Exception) { }
      try { oldDevice?.close() } catch (_: Exception) { }
      try { oldReader?.close() } catch (_: Exception) { }
      oldThread?.quitSafely()
    }
    // Close on the camera's own thread, after any frame it is handling.
    if (oldHandler == null || !oldHandler.post(close)) close.run()
  }

  private fun fail(reason: String) {
    if (!running) return
    Log.w(TAG, "Camera light meter stopped: $reason")
    stop()
    onError(reason)
  }

  @Suppress("DEPRECATION")
  private fun openSession(camera: CameraDevice, imageReader: ImageReader, fps: Pair<Int, Int>?, workerHandler: Handler) {
    try {
      camera.createCaptureSession(listOf(imageReader.surface), object : CameraCaptureSession.StateCallback() {
        override fun onConfigured(captureSession: CameraCaptureSession) {
          if (!running) { captureSession.close(); return }
          session = captureSession
          try {
            val request = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
              addTarget(imageReader.surface)
              set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
              set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
              if (fps != null) set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, Range(fps.first, fps.second))
            }.build()
            captureSession.setRepeatingRequest(request, capture, workerHandler)
          } catch (e: Exception) {
            fail("request ${e.message}")
          }
        }
        override fun onConfigureFailed(captureSession: CameraCaptureSession) { fail("configure") }
      }, workerHandler)
    } catch (e: Exception) {
      fail("session ${e.message}")
    }
  }

  private val capture = object : CameraCaptureSession.CaptureCallback() {
    override fun onCaptureCompleted(captureSession: CameraCaptureSession, request: CaptureRequest, result: TotalCaptureResult) {
      val y = luma
      if (!running || y < 0) return
      val now = SystemClock.elapsedRealtime()
      if (now - lastEmit < EMIT_MS) return
      val exposure = result.get(CaptureResult.SENSOR_EXPOSURE_TIME) ?: return
      val iso = result.get(CaptureResult.SENSOR_SENSITIVITY) ?: return
      val lens = result.get(CaptureResult.LENS_APERTURE) ?: aperture
      val lux = CameraLightRule.lux(y, exposure, iso, lens)
      if (lux < 0) return
      lastEmit = now
      onLux(lux)
    }
  }

  companion object {
    private const val TAG = "AzamCameraLight"
    /** About five readings a second, like the light sensor the counter was tuned on. */
    private const val EMIT_MS = 180L

    private fun frontCameraId(manager: CameraManager): String? =
      manager.cameraIdList.firstOrNull { id ->
        manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
      }

    fun hasFrontCamera(context: Context): Boolean = try {
      context.getSystemService(CameraManager::class.java)?.let { frontCameraId(it) } != null
    } catch (_: Exception) {
      false
    }
  }
}

/** The light estimate, free of Android camera classes so it can be unit-tested. */
internal object CameraLightRule {
  const val TYPICAL_APERTURE = 2.0f
  /** The brightness auto exposure aims for (mid-grey) on the 0–255 luma scale. */
  const val MID_GREY = 118.0
  /** Incident-light meter calibration: illuminance ≈ 2.5 × 2^EV100 (ISO 2720, C = 250). */
  private const val CALIBRATION = 2.5

  /**
   * Illuminance estimate from one frame: the exposure the camera chose (2^EV100 = N²/t × 100/ISO)
   * says how bright the scene is, and how far the frame's average sits from mid-grey corrects for
   * an exposure that has not caught up yet (or has hit its limit in the dark). -1 when unknown.
   */
  fun lux(luma: Double, exposureNs: Long, iso: Int, aperture: Float): Double {
    if (luma < 0 || exposureNs <= 0 || iso <= 0 || aperture <= 0f) return -1.0
    val seconds = exposureNs / 1e9
    val exposureValue = aperture.toDouble() * aperture / seconds * (100.0 / iso)
    return CALIBRATION * exposureValue * (luma / MID_GREY)
  }

  /** The smallest frame of at least 160×120: enough for an average, cheap to read. */
  fun pickSize(sizes: List<Pair<Int, Int>>): Pair<Int, Int>? =
    sizes.filter { it.first >= 160 && it.second >= 120 }.minByOrNull { it.first * it.second }
      ?: sizes.minByOrNull { it.first * it.second }

  /** A low frame rate (about ten a second) that still lets exposure grow long in a dark room. */
  fun pickFps(ranges: List<Pair<Int, Int>>): Pair<Int, Int>? =
    ranges.filter { it.second >= 10 }.sortedWith(compareBy({ it.second }, { it.first })).firstOrNull()

  /** Average of the luma plane, sampled on a grid of about 48 points across the short side. */
  fun meanLuma(buffer: ByteBuffer, width: Int, height: Int, rowStride: Int, pixelStride: Int): Double {
    val step = maxOf(1, minOf(width, height) / 48)
    var sum = 0L
    var count = 0
    var y = 0
    while (y < height) {
      val row = y * rowStride
      var x = 0
      while (x < width) {
        val index = row + x * pixelStride
        if (index < buffer.limit()) {
          sum += buffer.get(index).toInt() and 0xFF
          count++
        }
        x += step
      }
      y += step
    }
    return if (count == 0) -1.0 else sum.toDouble() / count
  }
}
