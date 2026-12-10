package expo.modules.whatsappotp

import android.content.Context

private const val PREFS = "expo.modules.whatsappotp"
private const val KEY_EXPECTED = "expectedId"

/**
 * The handshake id and the code WhatsApp handed back. The receiver activity can run before the JS side is listening (the app may have
 * been in the background), so a code that arrives with no listener waits here until the module takes it. The id is also kept in the
 * app's private SharedPreferences: Android can end the process while the person is in WhatsApp, and the receiver activity then starts a
 * new one that must still know which handshake to accept. The code itself is never written down.
 */
object OtpHandshake {
  @Volatile
  private var expectedId: String? = null

  @Volatile
  private var pendingCode: String? = null

  @Volatile
  var listener: ((String) -> Unit)? = null

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun begin(context: Context, id: String) {
    expectedId = id
    pendingCode = null
    prefs(context).edit().putString(KEY_EXPECTED, id).apply()
  }

  fun expected(context: Context): String? = expectedId ?: prefs(context).getString(KEY_EXPECTED, null)?.also { expectedId = it }

  /** One code per handshake: once it is accepted, a second intent with the same id is ignored. */
  fun accept(context: Context, code: String) {
    expectedId = null
    prefs(context).edit().remove(KEY_EXPECTED).apply()
    val current = listener
    if (current != null) current(code) else pendingCode = code
  }

  fun takePending(): String? {
    val code = pendingCode
    pendingCode = null
    return code
  }

  fun cancel(context: Context) {
    expectedId = null
    pendingCode = null
    prefs(context).edit().remove(KEY_EXPECTED).apply()
  }
}
