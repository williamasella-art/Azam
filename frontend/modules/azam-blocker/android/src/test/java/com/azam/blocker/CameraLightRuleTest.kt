package com.azam.blocker

import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CameraLightRuleTest {
  @Test
  fun brighterSceneShorterExposureMeansMoreLux() {
    // Same mid-grey frame: a room lamp at 1/60 s ISO 400 versus a shaded chest at 1/15 s ISO 1600.
    val lamp = CameraLightRule.lux(118.0, 16_666_667L, 400, 2.0f)
    val shade = CameraLightRule.lux(118.0, 66_666_667L, 1600, 2.0f)
    assertTrue(lamp > 0)
    assertEquals(16.0, lamp / shade, 0.01)
  }

  @Test
  fun darkFrameAtTheExposureLimitStillReadsDarker() {
    val limit = CameraLightRule.lux(118.0, 66_666_667L, 3200, 2.0f)
    val darker = CameraLightRule.lux(30.0, 66_666_667L, 3200, 2.0f)
    assertEquals(30.0 / 118.0, darker / limit, 1e-9)
  }

  @Test
  fun unknownExposureIsNoReading() {
    assertEquals(-1.0, CameraLightRule.lux(100.0, 0L, 100, 2.0f), 0.0)
    assertEquals(-1.0, CameraLightRule.lux(-1.0, 1_000_000L, 100, 2.0f), 0.0)
  }

  @Test
  fun picksTheSmallestUsableFrameAndALowFrameRate() {
    assertEquals(176 to 144, CameraLightRule.pickSize(listOf(1920 to 1080, 176 to 144, 144 to 96, 640 to 480)))
    assertEquals(144 to 96, CameraLightRule.pickSize(listOf(144 to 96)))
    assertEquals(7 to 15, CameraLightRule.pickFps(listOf(30 to 30, 15 to 30, 7 to 15, 15 to 15, 5 to 5)))
  }

  @Test
  fun averagesTheLumaPlane() {
    val width = 160
    val height = 120
    val buffer = ByteBuffer.allocate(width * height)
    for (i in 0 until width * height) buffer.put(i, (if (i % width < width / 2) 0 else 200).toByte())
    assertEquals(100.0, CameraLightRule.meanLuma(buffer, width, height, width, 1), 5.0)
  }
}
