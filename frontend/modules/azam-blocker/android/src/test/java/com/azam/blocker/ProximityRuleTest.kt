package com.azam.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProximityRuleTest {
  @Test fun binarySensorReadsZeroAsNearAndItsRangeAsFar() {
    for (max in listOf(1f, 5f, 8f, 10f)) {
      assertTrue(ProximityRule.isNear(0f, max))
      assertFalse(ProximityRule.isNear(max, max))
    }
  }
  @Test fun measuringSensorIsNearOnlyWithinFiveCentimetres() {
    assertTrue(ProximityRule.isNear(3f, 10f))
    assertFalse(ProximityRule.isNear(5f, 10f))
    assertFalse(ProximityRule.isNear(8f, 10f))
    assertFalse(ProximityRule.isNear(40f, 100f))
  }
  @Test fun shortRangeSensorUsesItsOwnRange() {
    assertTrue(ProximityRule.isNear(0.5f, 1f))
    assertFalse(ProximityRule.isNear(1f, 1f))
  }
  @Test fun errorValuesAreNeverNear() {
    assertFalse(ProximityRule.isNear(-1f, 5f))
    assertFalse(ProximityRule.isNear(Float.NaN, 5f))
  }
  @Test fun unknownRangeFallsBackToFiveCentimetres() {
    assertEquals(5f, ProximityRule.range(0f), 0f)
    assertEquals(5f, ProximityRule.range(Float.NaN), 0f)
    assertTrue(ProximityRule.isNear(0f, 0f))
    assertFalse(ProximityRule.isNear(5f, 0f))
  }
}
