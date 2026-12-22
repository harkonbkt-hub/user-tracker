package id.tracker.user

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.*
import android.os.*
import org.json.JSONObject
import java.util.concurrent.Executors

class LocationService : Service() {
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var last: Location? = null
    private var sentAt = 0L
    private var started = false
    private var wake: PowerManager.WakeLock? = null
    private val prefs by lazy { getSharedPreferences("tracker", MODE_PRIVATE) }

    private val listener = object : LocationListener {
        override fun onLocationChanged(l: Location) {
            // Jangan timpa GPS yang akurat dengan posisi jaringan yang kasar
            val old = last
            if (old == null || l.accuracy <= old.accuracy * 2 || l.time - old.time > 30_000) { last = l; push(10_000) }
        }
        override fun onProviderEnabled(p: String) {}
        override fun onProviderDisabled(p: String) {}
        @Deprecated("Diperlukan Android lama")
        override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
    }
    private val beat = object : Runnable {
        override fun run() { push(20_000); main.postDelayed(this, 5_000) }
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (started) return START_STICKY
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel("loc", "Berbagi lokasi", NotificationManager.IMPORTANCE_LOW))
            val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
            val note = Notification.Builder(this, "loc")
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("Lokasi sedang dibagikan ke admin")
                .setContentText("Ketuk untuk membuka atau berhenti")
                .setContentIntent(open).setOngoing(true).build()
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            else startForeground(1, note)
            val lm = getSystemService(LocationManager::class.java)
            for (p in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER))
                if (p in lm.allProviders) lm.requestLocationUpdates(p, 10_000L, 0f, listener, Looper.getMainLooper())
            wake = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tracker:loc").apply { acquire() }
            main.post(beat)
            started = true
        } catch (e: SecurityException) { stopSelf() }
        return START_STICKY
    }

    private fun push(gap: Long) {
        val l = last ?: return
        val now = SystemClock.elapsedRealtime()
        if (now - sentAt < gap) return
        val token = prefs.getString("token", null) ?: return
        val base = prefs.getString("url", null) ?: return
        sentAt = now
        val body = JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("acc", l.accuracy.toDouble())
        io.execute {
            try {
                if (Api.call(base, "/api/location", "POST", token, body).first == 401) {
                    prefs.edit().remove("token").apply()
                    stopSelf()
                }
            } catch (_: Exception) { } // offline: dicoba lagi pada update berikutnya
        }
    }

    override fun onDestroy() {
        main.removeCallbacks(beat)
        getSystemService(LocationManager::class.java).removeUpdates(listener)
        wake?.release()
        io.shutdown()
        super.onDestroy()
    }
}
