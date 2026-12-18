package io.github.notmehul.footprint

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Recording, route alerts, map files, Health Connect (src/platform/native.ts).
        registerPlugin(FootprintPlugin::class.java)
        // Backups to the folder the person picks (src/state/backup.svelte.ts).
        registerPlugin(FolderSyncPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
