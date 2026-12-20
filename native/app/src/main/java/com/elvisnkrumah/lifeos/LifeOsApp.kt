package com.elvisnkrumah.lifeos

import android.app.Application
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import com.elvisnkrumah.lifeos.core.lock.AppLockState
import com.elvisnkrumah.lifeos.core.notify.Push
import com.elvisnkrumah.lifeos.core.notify.Reminders
import com.elvisnkrumah.lifeos.core.sync.SyncWorker
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import com.elvisnkrumah.lifeos.widget.publishShortcuts
import com.elvisnkrumah.lifeos.widget.refreshWidgets
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

@OptIn(FlowPreview::class)
class LifeOsApp : Application() {
    lateinit var graph: AppGraph
        private set

    override fun onCreate() {
        super.onCreate()
        graph = AppGraph(this)
        SyncWorker.schedule(this)
        Reminders.createChannel(this)
        Push.init(this)
        graph.scope.launch { graph.awaitSession(); Push.register(graph.supabase) }
        publishShortcuts(this)

        // Widgets follow the data: redraw after any change to balances, or a
        // change of the widget setting. Debounced so a sync redraws once.
        graph.scope.launch {
            combine(graph.wallet.wallet.map { it.balances to it.saved }, graph.prefs.flow.map { it.widgetAmounts to it.hideAmounts }) { a, b -> a to b }
                .distinctUntilChanged().debounce(1500).collect { refreshWidgets(this@LifeOsApp) }
        }

        // Reminders follow the setting. The flag is mirrored into plain
        // SharedPreferences because the boot receiver can't wait on DataStore.
        graph.scope.launch {
            graph.prefs.flow.map { it.reminders }.distinctUntilChanged().collect { on ->
                getSharedPreferences("lifeos_reminders", MODE_PRIVATE).edit().putBoolean("on", on).apply()
                Reminders.apply(this@LifeOsApp, on)
            }
        }

        // When the app locks, the vault's key is forgotten too.
        graph.scope.launch { AppLockState.locked.collect { if (it) graph.vault.lock() } }

        // Coming back to the app: sync, and after 30 s away re-arm the lock and start on Home.
        ProcessLifecycleOwner.get().lifecycle.addObserver(object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                AppLockState.onForeground()
                ReturnHome.onForeground()
                graph.scope.launch { graph.awaitSession(); graph.sync.sync() }
            }
            override fun onStop(owner: LifecycleOwner) {
                AppLockState.onBackground()
                ReturnHome.onBackground()
            }
        })
    }
}
