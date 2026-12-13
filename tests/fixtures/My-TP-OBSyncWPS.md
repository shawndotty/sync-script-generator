<%*
/*
** type: sync
** for: wps
*/
const {wpsAppIDForSync, wpsAppSecretForSync, wpsBaseIDForSync, wpsTableIDForSync, wpsCliPath, attachmentSyncForWps, attachmentFieldNameForWps, attachmentExtensionsForWps} = app.plugins.plugins["ioto-settings"].settings;

// SSG:BEGIN CONFIG
const wps = {
    appID: `${wpsAppIDForSync}`,
    appKey: `${wpsAppSecretForSync}`,
    defaultFileID: `${wpsBaseIDForSync}`,
    defaultSheetID: `${wpsTableIDForSync}`,
    syncSettings: {
        attachmentSync: `${attachmentSyncForWps}` === "true",
        ...(attachmentFieldNameForWps ? { attachmentFieldName: `${attachmentFieldNameForWps}` } : {}),
        attachmentExtensions: `${attachmentExtensionsForWps || "pdf,png,jpg,jpeg"}`,
    },
    wpsCliPath: `${wpsCliPath || ""}`
}
// SSG:END CONFIG

await tp.user.ObSyncWps(tp, this.app, wps);
_%>
