package com.azam.blocker

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LockVerseRulesTest {
  @Test fun carouselIsOnWhenAMagazineProviderIsRegistered() {
    assertTrue(LockVerseRules.carouselActive("com.miui.android.fashiongallery.lockscreen_magazine_provider"))
    assertTrue(LockVerseRules.carouselActive("com.mfashiongallery.emag.lockscreen_magazine_provider"))
  }

  @Test fun carouselIsOffWhenNothingOrTheNoneProviderIsStored() {
    assertFalse(LockVerseRules.carouselActive(null))
    assertFalse(LockVerseRules.carouselActive(""))
    assertFalse(LockVerseRules.carouselActive("null"))
    assertFalse(LockVerseRules.carouselActive("com.miui.home.none_provider"))
  }

  @Test fun replacedOnlyWhenTheLockWallpaperIsNoLongerOurs() {
    assertTrue(LockVerseRules.replaced(ours = 10, current = 11))
    assertFalse(LockVerseRules.replaced(ours = 10, current = 10))
    assertFalse("never set by this version", LockVerseRules.replaced(ours = 0, current = 11))
    assertFalse("the phone gave no id", LockVerseRules.replaced(ours = 10, current = -1))
  }

  @Test fun turningOffLeavesSomeoneElsesLockWallpaperAlone() {
    assertTrue(LockVerseRules.mayClear(ours = 10, current = 10))
    assertFalse(LockVerseRules.mayClear(ours = 10, current = 11))
    assertTrue(LockVerseRules.mayClear(ours = 0, current = 11))
  }

  @Test fun notificationText() {
    assertEquals("Ayat hari ini · QS. Al-Insyirah 94:5", LockVerseRules.title("Ayat hari ini", "QS. Al-Insyirah 94:5"))
    assertEquals("Ayat hari ini", LockVerseRules.title("Ayat hari ini", " "))
    assertEquals("Maka, sesungguhnya beserta kesulitan ada kemudahan.", LockVerseRules.shortText("فَاِنَّ مَعَ الْعُسْرِ يُسْرًاۙ", "Maka, sesungguhnya beserta kesulitan ada kemudahan."))
    assertEquals("فَاِنَّ", LockVerseRules.shortText("فَاِنَّ", ""))
    assertEquals("فَاِنَّ\n\nMaka", LockVerseRules.bigText("فَاِنَّ", "Maka"))
    assertEquals("Maka", LockVerseRules.bigText("", "Maka"))
  }

  @Test fun repostAfterLockNeverLoops() {
    assertTrue(LockVerseRules.mayRepost(now = 1_000, pausedUntil = 0))
    assertFalse(LockVerseRules.mayRepost(now = 1_000, pausedUntil = 5_000))
    assertTrue(LockVerseRules.keepWaitingForLock(now = 3_000, screenOffAt = 0))
    assertFalse("the phone never locked", LockVerseRules.keepWaitingForLock(now = 5_000, screenOffAt = 0))
    assertTrue("screen came on right after the repost", LockVerseRules.wokeByRepost(screenOnAt = 10_200, lastRepostAt = 10_000))
    assertFalse("the user turned it on later", LockVerseRules.wokeByRepost(screenOnAt = 11_000, lastRepostAt = 10_000))
    assertFalse("no repost yet", LockVerseRules.wokeByRepost(screenOnAt = 900, lastRepostAt = 0))
    assertFalse("screen on before the repost", LockVerseRules.wokeByRepost(screenOnAt = 9_000, lastRepostAt = 10_000))
    // One quick wake is a person; two in a row is the phone lighting up for each repost.
    val once = LockVerseRules.nextWakeCount(true, 0)
    assertFalse(LockVerseRules.shouldPause(once))
    assertTrue(LockVerseRules.shouldPause(LockVerseRules.nextWakeCount(true, once)))
    assertEquals(0, LockVerseRules.nextWakeCount(false, once))
  }
}
