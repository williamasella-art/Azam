package com.azam.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReelTrackerTest {
  @Test fun firstSwipeCountsWhenItStartsMidScroll() {
    val t = ReelTracker()
    assertFalse(t.onIndex(0, 1)) // first event, already mid-swipe: the starting point
    assertTrue(t.onIndex(1, 1))
    assertFalse(t.onIndex(1, 1))
    assertTrue(t.onIndex(2, 2))
  }
  @Test fun goingBackOrAFeedDoesNotCount() {
    val t = ReelTracker()
    t.onIndex(3, 3)
    assertFalse(t.onIndex(2, 2))
    assertFalse(t.onIndex(3, 3))
    assertFalse(t.onIndex(4, 6))
    assertTrue(t.onIndex(4, 4))
  }
  @Test fun offsetsCountAPageAtSixtyPercent() {
    val t = ReelTracker()
    assertFalse(t.onDelta(500, 2000))
    assertTrue(t.onDelta(800, 2000))
    assertTrue(t.deltaSeen)
  }
  @Test fun pageFromBelowCountsOnceSettled() {
    val t = ReelTracker()
    // Settled on page A, then page B slides in from below while A slides out at the top.
    assertFalse(t.onPage(1, 84, 2138, 84, 2138))
    assertFalse(t.onPage(1, 84, 1200, 84, 2138))
    assertFalse(t.onPage(2, 1200, 2138, 84, 2138))
    assertTrue(t.onPage(2, 84, 2138, 84, 2138))
    assertFalse(t.onPage(2, 84, 2138, 84, 2138))
  }
  @Test fun firstSwipeInPagerModeCounts() {
    val t = ReelTracker()
    assertFalse(t.onPage(1, 84, 900, 84, 2138))
    assertFalse(t.onPage(2, 900, 2138, 84, 2138))
    assertTrue(t.onPage(2, 84, 2138, 84, 2138))
  }
  @Test fun pageFromAboveDoesNotCount() {
    val t = ReelTracker()
    t.onPage(2, 84, 2138, 84, 2138)
    assertFalse(t.onPage(1, 84, 1000, 84, 2138)) // previous page comes down from the top
    assertFalse(t.onPage(2, 1000, 2138, 84, 2138))
    assertFalse(t.onPage(1, 84, 2138, 84, 2138))
  }
  @Test fun resetForgetsEverything() {
    val t = ReelTracker()
    t.onIndex(5, 5); t.onDelta(100, 2000)
    t.reset()
    assertFalse(t.deltaSeen)
    assertEquals(false, t.onIndex(0, 0))
  }
}
