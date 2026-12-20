package com.elvisnkrumah.lifeos.core.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.elvisnkrumah.lifeos.LifeOsApp
import io.github.jan.supabase.auth.auth
import java.util.concurrent.TimeUnit

/** Background sync every few hours while online, so the app opens up to date. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val graph = (applicationContext as LifeOsApp).graph
        graph.awaitSession()
        // Signed out: nothing to sync, and retrying would only back off forever.
        if (graph.supabase.auth.currentUserOrNull() == null) return Result.success()
        return if (graph.sync.sync()) Result.success() else Result.retry()
    }

    companion object {
        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<SyncWorker>(3, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork("lifeos-sync", ExistingPeriodicWorkPolicy.KEEP, request)
        }
    }
}
