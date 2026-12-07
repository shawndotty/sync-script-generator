<%*
/*
** type: fetch
** for: feishu
*/
const {feishuAppIDForFetch, feishuAppSecretForFetch, feishuBaseIDForFetch, feishuTableIDForFetch, attachmentSyncForFeishu} = app.plugins.plugins["ioto-settings"].settings;

// SSG:BEGIN CONFIG
const feishu = {
	appID: `${feishuAppIDForFetch}`,
	appSecret: `${feishuAppSecretForFetch}`,
	defaultAppToken: `${feishuBaseIDForFetch}`,
	defaultTableID: `${feishuTableIDForFetch}`,
	syncSettings: {
    	attachmentSync: `${attachmentSyncForFeishu}` === "true",
	},
	tables: [
		{
			sourceName: "Demo1",
			targetFolderPath: "FeishuDemo1",
			appToken: "",
			tableID: "xxxxtableIDxxxx",
			viewID: "xxxxviewIDxxxx",
		}
	]
}
// SSG:END CONFIG

await tp.user.ObSyncFeishu(tp, this.app, feishu, {
fetchOnly: true
});
_%>