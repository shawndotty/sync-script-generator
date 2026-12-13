<%*
/*
** type: fetch
** for: wps
*/
const {wpsAppIDForFetch, wpsAppSecretForFetch, wpsBaseIDForFetch, wpsTableIDForFetch, wpsCliPath, attachmentSyncForWps} = app.plugins.plugins["ioto-settings"].settings;

const wps = {
	appID: `${wpsAppIDForFetch}`,
	appKey: `${wpsAppSecretForFetch}`,
	defaultFileID: `${wpsBaseIDForFetch}`,
	defaultSheetID: `${wpsTableIDForFetch}`,
	wpsCliPath: `${wpsCliPath || ""}`,
	syncSettings: {
    	attachmentSync: `${attachmentSyncForWps}` === "true",
	},
	tables: [
		{
			sourceName: "Demo1",
			targetFolderPath: "Demo/Wps/Fetch",
			sheetID: `${wpsTableIDForFetch}`,
			viewID: "xxxxviewIDxxxx",
		}
	]
}

await tp.user.ObSyncWps(tp, this.app, wps, {
fetchOnly: true
});
_%>