import { App, ButtonComponent, Modal } from "obsidian";

export function confirmAction(app: App, title: string, message: string, acceptText: string): Promise<boolean> {
	return new Promise((resolve) => {
		const modal = new (class extends Modal {
			onOpen() {
				this.titleEl.setText(title);
				this.contentEl.setText(message);
				const actionsEl = this.contentEl.createDiv({ cls: "ssg-modal-actions" });
				new ButtonComponent(actionsEl).setButtonText(acceptText).setCta().onClick(() => { resolve(true); this.close(); });
				new ButtonComponent(actionsEl).setButtonText("取消").onClick(() => { resolve(false); this.close(); });
			}
			onClose() { this.contentEl.empty(); }
		})(app);
		modal.onClose = () => { resolve(false); modal.contentEl.empty(); };
		modal.open();
	});
}
