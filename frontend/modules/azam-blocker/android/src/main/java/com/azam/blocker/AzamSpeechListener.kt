package com.azam.blocker

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/**
 * Listens while the user holds the alarm's microphone button and reports what the phone's speech
 * service heard. Nothing is recorded or kept: the service only returns text guesses.
 * Android requires SpeechRecognizer to live on the main thread, so every call is posted there.
 */
class AzamSpeechListener(private val context: Context, private val emit: (Map<String, Any?>) -> Unit) {
  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private var session = 0
  private var lastLevelAt = 0L

  fun available(): Boolean = runCatching { SpeechRecognizer.isRecognitionAvailable(context) }.getOrDefault(false)

  fun start(language: String, hint: String) {
    main.post {
      destroy()
      if (!available()) {
        emit(mapOf("type" to "error", "code" to "unavailable"))
        return@post
      }
      val current = ++session
      val engine = runCatching { SpeechRecognizer.createSpeechRecognizer(context) }.getOrNull()
      if (engine == null) {
        emit(mapOf("type" to "error", "code" to "unavailable"))
        return@post
      }
      recognizer = engine
      engine.setRecognitionListener(listener(current))
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
        if (hint.isNotBlank() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, arrayListOf(hint))
        }
      }
      runCatching { engine.startListening(intent) }.onFailure {
        destroy()
        emit(mapOf("type" to "error", "code" to "start"))
      }
    }
  }

  /** Ends listening; the final guesses still arrive. */
  fun stop() {
    main.post { runCatching { recognizer?.stopListening() } }
  }

  /** Ends listening and drops anything still pending. */
  fun cancel() {
    main.post { destroy() }
  }

  private fun destroy() {
    session++
    val engine = recognizer ?: return
    recognizer = null
    runCatching { engine.cancel() }
    runCatching { engine.destroy() }
  }

  private fun texts(bundle: Bundle?): List<String> =
    bundle?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.filter { it.isNotBlank() }.orEmpty()

  private fun listener(current: Int) = object : RecognitionListener {
    private fun live() = current == session
    override fun onReadyForSpeech(params: Bundle?) { if (live()) emit(mapOf("type" to "ready")) }
    override fun onBeginningOfSpeech() { if (live()) emit(mapOf("type" to "speech")) }
    override fun onRmsChanged(rmsdB: Float) {
      if (!live()) return
      val now = SystemClock.elapsedRealtime()
      if (now - lastLevelAt < 120L) return
      lastLevelAt = now
      emit(mapOf("type" to "level", "level" to ((rmsdB + 2f) / 12f).coerceIn(0f, 1f).toDouble()))
    }
    override fun onBufferReceived(buffer: ByteArray?) = Unit
    override fun onEndOfSpeech() { if (live()) emit(mapOf("type" to "end")) }
    override fun onError(error: Int) {
      if (!live()) return
      val code = when (error) {
        SpeechRecognizer.ERROR_NO_MATCH -> "no-match"
        SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "silence"
        SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "permission"
        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
        SpeechRecognizer.ERROR_AUDIO -> "audio"
        else -> "error-$error"
      }
      destroy()
      emit(mapOf("type" to "error", "code" to code))
    }
    override fun onResults(results: Bundle?) {
      if (!live()) return
      val heard = texts(results)
      destroy()
      emit(mapOf("type" to "final", "texts" to heard))
    }
    override fun onPartialResults(partialResults: Bundle?) {
      if (!live()) return
      val heard = texts(partialResults)
      if (heard.isNotEmpty()) emit(mapOf("type" to "partial", "texts" to heard))
    }
    override fun onEvent(eventType: Int, params: Bundle?) = Unit
  }
}
