<%*
/*
** type: sync
** for: feishu
*/
const {feishuAppIDForSync, feishuAppSecretForSync, feishuBaseIDForSync, feishuTableIDForSync, attachmentSyncForFeishu, attachmentFieldNameForFeishu, attachmentExtensionsForFeishu} = app.plugins.plugins["ioto-settings"].settings;

// SSG:BEGIN CONFIG
const feishu = {
	appID: `${feishuAppIDForSync}`,
	appSecret: `${feishuAppSecretForSync}`,
	defaultAppToken: `${feishuBaseIDForSync}`,
	defaultTableID: `${feishuTableIDForSync}`,
	syncSettings: {
    	attachmentSync: `${attachmentSyncForFeishu}` === "true",
        ...(attachmentFieldNameForFeishu ? { attachmentFieldName: `${attachmentFieldNameForFeishu}` } : {}),
        attachmentExtensions: `${attachmentExtensionsForFeishu || "pdf,png,jpg,jpeg"}`,
	}
}
// SSG:END CONFIG

await tp.user.ObSyncFeishu(tp, this.app, feishu);
_%>