package com.trackingtcgcards.tracking_tcg_cards

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.sin

class MainActivity : FlutterActivity() {
    companion object {
        private const val SOUND_CHANNEL = "com.trackingtcgcards.app/sound"
        private const val SAMPLE_RATE = 44100
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SOUND_CHANNEL)
            .setMethodCallHandler { call, result ->
                if (call.method == "playTone") {
                    val kind = call.argument<String>("kind") ?: "success"
                    playTacticalTone(kind)
                    result.success(null)
                } else {
                    result.notImplemented()
                }
            }
    }

    private fun playTacticalTone(kind: String) {
        thread(start = true) {
            try {
                val pcm = when (kind) {
                    "capture" -> buildSweep(740.0, 980.0, 70, 0.35)
                    "turn" -> concatPcm(
                        buildNote(523.25, 65, 0.42),
                        buildNote(659.25, 95, 0.45)
                    )
                    "error" -> concatPcm(
                        buildSweep(260.0, 190.0, 90, 0.45),
                        buildSilence(30),
                        buildSweep(210.0, 150.0, 110, 0.42)
                    )
                    else -> concatPcm( // "success": crisp 3-note esports lock-in chime
                        buildNote(587.33, 70, 0.55),  // D5
                        buildSilence(15),
                        buildNote(880.0, 80, 0.62),   // A5
                        buildSilence(15),
                        buildHarmonicNote(1174.66, 175, 0.65) // D6 shimmer
                    )
                }

                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()

                val format = AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()

                val track = AudioTrack.Builder()
                    .setAudioAttributes(attrs)
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(pcm.size * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()

                track.write(pcm, 0, pcm.size)
                track.play()

                val durationMs = ((pcm.size.toDouble() / SAMPLE_RATE) * 1000.0).toLong() + 80L
                Thread.sleep(durationMs)
                track.stop()
                track.release()
            } catch (_: Throwable) {
                // Non-fatal audio playback error
            }
        }
    }

    private fun buildNote(freqHz: Double, durationMs: Int, gain: Double): ShortArray {
        val count = (SAMPLE_RATE * durationMs) / 1000
        val out = ShortArray(count)
        val attack = (SAMPLE_RATE * 0.008).toInt().coerceAtLeast(1)
        val release = (count * 0.35).toInt().coerceAtLeast(1)
        for (i in 0 until count) {
            val env = when {
                i < attack -> i.toDouble() / attack
                i > count - release -> (count - i).toDouble() / release
                else -> 1.0
            }
            val t = i.toDouble() / SAMPLE_RATE
            val sample = sin(2.0 * PI * freqHz * t) * gain * env
            out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(-32767, 32767).toShort()
        }
        return out
    }

    private fun buildHarmonicNote(freqHz: Double, durationMs: Int, gain: Double): ShortArray {
        val count = (SAMPLE_RATE * durationMs) / 1000
        val out = ShortArray(count)
        val attack = (SAMPLE_RATE * 0.006).toInt().coerceAtLeast(1)
        for (i in 0 until count) {
            val env = if (i < attack) {
                i.toDouble() / attack
            } else {
                val p = (i - attack).toDouble() / (count - attack).coerceAtLeast(1)
                (1.0 - p) * (1.0 - p)
            }
            val t = i.toDouble() / SAMPLE_RATE
            val fundamental = sin(2.0 * PI * freqHz * t)
            val overtone = 0.28 * sin(2.0 * PI * (freqHz * 1.5) * t)
            val sample = (fundamental + overtone) * 0.78 * gain * env
            out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(-32767, 32767).toShort()
        }
        return out
    }

    private fun buildSweep(startHz: Double, endHz: Double, durationMs: Int, gain: Double): ShortArray {
        val count = (SAMPLE_RATE * durationMs) / 1000
        val out = ShortArray(count)
        var phase = 0.0
        for (i in 0 until count) {
            val progress = i.toDouble() / count.coerceAtLeast(1)
            val freq = startHz + (endHz - startHz) * progress
            phase += 2.0 * PI * freq / SAMPLE_RATE
            val env = if (progress < 0.1) progress / 0.1 else (1.0 - progress)
            val sample = sin(phase) * gain * env
            out[i] = (sample * Short.MAX_VALUE).toInt().coerceIn(-32767, 32767).toShort()
        }
        return out
    }

    private fun buildSilence(durationMs: Int): ShortArray {
        return ShortArray((SAMPLE_RATE * durationMs) / 1000)
    }

    private fun concatPcm(vararg chunks: ShortArray): ShortArray {
        val total = chunks.sumOf { it.size }
        val result = ShortArray(total)
        var offset = 0
        for (chunk in chunks) {
            chunk.copyInto(result, offset)
            offset += chunk.size
        }
        return result
    }
}
