import { App, ButtonComponent, Modal } from "obsidian";
import { t } from "../lang/helpers";

export function confirmAction(app: App, title: string, message: string, acceptText: string): Promise<boolean> {
	return new Promise((resolve) => {
		const modal = new (class extends Modal {
			onOpen() {
				this.titleEl.setText(title);
				this.contentEl.setText(message);
				const actionsEl = this.contentEl.createDiv({ cls: "ssg-modal-actions" });
				new ButtonComponent(actionsEl).setButtonText(acceptText).setCta().onClick(() => { resolve(true); this.close(); });
				new ButtonComponent(actionsEl).setButtonText(t("GENERATOR_UI_CONFIRM_CANCEL")).onClick(() => { resolve(false); this.close(); });
			}
			onClose() { this.contentEl.empty(); }
		})(app);
		modal.onClose = () => { resolve(false); modal.contentEl.empty(); };
		modal.open();
	});
}
