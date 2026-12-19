package com.azam.blocker

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * The phone's launcher apps for the app pickers (blocker, time limit), each with a small icon file. Icons are drawn
 * once per app version into the cache and reused, so opening a picker again costs only the labels.
 */
internal object InstalledApps {
  private const val DIR = "app-icons"

  fun list(context: Context): List<Map<String, String>> {
    val pm = context.packageManager
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val infos = if (Build.VERSION.SDK_INT >= 33) pm.queryIntentActivities(launcher, PackageManager.ResolveInfoFlags.of(0))
      else @Suppress("DEPRECATION") pm.queryIntentActivities(launcher, 0)
    val dir = File(context.cacheDir, DIR).apply { mkdirs() }
    val size = (48 * context.resources.displayMetrics.density).toInt().coerceIn(72, 144)
    val seen = HashSet<String>()
    val apps = infos.mapNotNull { info ->
      val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
      if (pkg == context.packageName || !seen.add(pkg)) return@mapNotNull null
      val label = runCatching { info.loadLabel(pm).toString().trim() }.getOrDefault("").ifEmpty { pkg }
      val stamp = runCatching { pm.getPackageInfo(pkg, 0).lastUpdateTime }.getOrDefault(0L)
      Triple(info, label, File(dir, "$pkg-$stamp.png"))
    }
    // First run draws the missing icons on a few threads; later runs find them all on disk.
    val missing = apps.filter { !it.third.exists() }
    if (missing.isNotEmpty()) {
      val pool = Executors.newFixedThreadPool(3)
      missing.forEach { (info, _, file) ->
        pool.execute { runCatching { write(info.loadIcon(pm), file, size) } }
      }
      pool.shutdown()
      pool.awaitTermination(20, TimeUnit.SECONDS)
      // An app updated since last time left an older icon behind.
      val current = apps.map { it.third.name }.toHashSet()
      dir.listFiles()?.forEach { if (it.name !in current && it.name.endsWith(".png")) it.delete() }
    }
    return apps.map { (info, label, file) ->
      mapOf("label" to label, "packageName" to info.activityInfo.packageName, "icon" to if (file.exists()) Uri.fromFile(file).toString() else "")
    }.sortedBy { it["label"]!!.lowercase() }
  }

  private fun write(drawable: Drawable, file: File, size: Int) {
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.draw(Canvas(bitmap))
    val tmp = File(file.parentFile, file.name + ".tmp")
    FileOutputStream(tmp).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    bitmap.recycle()
    tmp.renameTo(file)
  }
}
