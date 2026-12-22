package id.tracker.user

import android.Manifest.permission.*
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.widget.*
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private val prefs by lazy { getSharedPreferences("tracker", MODE_PRIVATE) }

    override fun onCreate(state: Bundle?) { super.onCreate(state); render() }

    private fun render() {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(48, 96, 48, 48) }
        fun text(s: String) = TextView(this).apply { text = s; textSize = 18f; box.addView(this) }
        fun field(h: String, v: String = "", type: Int = InputType.TYPE_CLASS_TEXT) =
            EditText(this).apply { hint = h; setText(v); inputType = type; box.addView(this) }
        fun button(s: String, run: () -> Unit) = Button(this).apply { text = s; setOnClickListener { run() }; box.addView(this) }

        if (prefs.getString("token", null) != null) {
            text("Anda sudah masuk. Lokasi dibagikan ke admin, termasuk saat layar mati.")
            button("Keluar dan berhenti berbagi") { logout() }
        } else {
            val url = field("Alamat server (https://...)", prefs.getString("url", "")!!, InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI)
            val name = field("Username")
            val code = field("Password", type = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
            val ok = CheckBox(this).apply { text = "Saya setuju lokasi saya dilihat admin, termasuk saat layar mati, sampai saya keluar."; box.addView(this) }
            button("Masuk dan mulai berbagi") {
                val base = url.text.toString().trim().trimEnd('/')
                if (!ok.isChecked || !base.startsWith("https://") || name.text.isBlank()) toast("Lengkapi data dan centang persetujuan")
                else login(base, name.text.toString(), code.text.toString())
            }
        }
        setContentView(ScrollView(this).apply { addView(box) })
        if (prefs.getString("token", null) != null) start()
    }

    private fun login(base: String, name: String, code: String) = thread {
        try {
            val body = JSONObject().put("username", name).put("password", code).put("consent", true)
            val (status, res) = Api.call(base, "/api/join", "POST", body = body)
            if (status == 201) {
                prefs.edit().putString("url", base).putString("token", JSONObject(res).getString("token")).apply()
                runOnUiThread { render() }
            } else runOnUiThread { toast("Gagal masuk ($status)") }
        } catch (e: Exception) { runOnUiThread { toast("Server tidak terjangkau") } }
    }

    private fun logout() {
        val base = prefs.getString("url", "")!!
        val token = prefs.getString("token", null)
        prefs.edit().remove("token").apply()
        stopService(Intent(this, LocationService::class.java))
        thread { try { Api.call(base, "/api/location", "DELETE", token) } catch (_: Exception) { } }
        render()
    }

    private fun start() {
        if (checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED)
            startForegroundService(Intent(this, LocationService::class.java))
        else requestPermissions(
            if (Build.VERSION.SDK_INT >= 33) arrayOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION, POST_NOTIFICATIONS)
            else arrayOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION), 1)
    }

    override fun onRequestPermissionsResult(code: Int, p: Array<out String>, r: IntArray) {
        if (checkSelfPermission(ACCESS_FINE_LOCATION) == PERMISSION_GRANTED) start()
        else toast("Izinkan lokasi presisi di Pengaturan, lalu buka aplikasi lagi")
    }

    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_LONG).show()
}
