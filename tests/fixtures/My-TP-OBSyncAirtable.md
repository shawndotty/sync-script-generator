<%*
/*
** type: sync
** for: airtable
*/
const {airtableAPIKeyForSync, airtableBaseIDForSync, airtableTableIDForSync, attachmentSyncForAirtable, attachmentFieldNameForAirtable, attachmentExtensionsForAirtable} = app.plugins.plugins["ioto-settings"].settings;

const airtable = {
	apiKey: `${airtableAPIKeyForSync}`,
	defaultBaseID: `${airtableBaseIDForSync}`,
	defaultTableID: `${airtableTableIDForSync}`,
	syncSettings: {
    	attachmentSync: `${attachmentSyncForAirtable}` === "true",
        ...(attachmentFieldNameForAirtable ? { attachmentFieldName: `${attachmentFieldNameForAirtable}` } : {}),
        attachmentExtensions: `${attachmentExtensionsForAirtable || "pdf,png,jpg,jpeg"}`,
	}
}

await tp.user.ObSyncAirtable(tp, this.app, airtable);
_%>
