package id.tracker.user

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object Api {
    // Mengembalikan (status, isi). Panggil di luar thread utama.
    fun call(base: String, path: String, method: String, token: String? = null, body: JSONObject? = null): Pair<Int, String> {
        val c = URL(base + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            token?.let { c.setRequestProperty("Authorization", "Bearer $it") }
            body?.let {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { out -> out.write(it.toString().toByteArray()) }
            }
            val status = c.responseCode
            return status to if (status < 300) c.inputStream.bufferedReader().readText() else ""
        } finally { c.disconnect() }
    }
}
