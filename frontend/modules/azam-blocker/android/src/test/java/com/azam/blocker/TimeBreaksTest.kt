package com.azam.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TimeBreaksTest {
  private val min = 60_000L
  private val budget = 30 * min

  @Test fun appsAreFreeUntilTheDailyMinutesAreSpent() {
    assertNull(TimeBreaks.check(TimeBreaks.State(0, 0L, 0L), 29 * min, budget, 1_000L))
  }

  @Test fun breaksGrowLongerWithARoundOfUseBetween() {
    var now = 1_000_000L
    var used = budget
    var state = TimeBreaks.State(0, 0L, 0L)
    for ((i, expected) in listOf(5, 10, 15, 30, 45, 60, 60).withIndex()) {
      val lock = TimeBreaks.check(state, used, budget, now)!!
      assertEquals(i + 1, lock.step)
      assertEquals(now + expected * min, lock.lockUntil)
      // Still the same break a minute later.
      assertEquals(lock, TimeBreaks.check(lock, used, budget, now + min))
      // After the break: free again for the round, then the next break.
      now = lock.lockUntil
      assertNull(TimeBreaks.check(lock, used + TimeBreaks.ROUND_MS - 1, budget, now))
      used += TimeBreaks.ROUND_MS
      state = lock
    }
  }
}
