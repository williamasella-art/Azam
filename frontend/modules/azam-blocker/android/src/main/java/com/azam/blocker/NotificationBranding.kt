package com.azam.blocker

import android.app.Notification
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory

/** Azam's mark on its own notifications: a white silhouette in the status bar and the full-colour logo beside the text. */
internal object NotificationBranding {
  private const val COLOR = 0xFF0B7FC4.toInt()
  @Volatile private var logo: Bitmap? = null

  fun apply(context: Context, builder: Notification.Builder): Notification.Builder {
    builder.setSmallIcon(R.drawable.azam_notification).setColor(COLOR)
    largeIcon(context)?.let { builder.setLargeIcon(it) }
    return builder
  }

  private fun largeIcon(context: Context): Bitmap? = logo
    ?: runCatching { BitmapFactory.decodeResource(context.resources, R.drawable.azam_logo) }.getOrNull()?.also { logo = it }
}
