import { App, ButtonComponent, Modal } from "obsidian";

export function confirmAction(app: App, title: string, message: string, acceptText: string): Promise<boolean> {
	return new Promise((resolve) => {
		const modal = new (class extends Modal {
			onOpen() {
				this.titleEl.setText(title);
				this.contentEl.setText(message);
				new ButtonComponent(this.contentEl).setButtonText(acceptText).setCta().onClick(() => { resolve(true); this.close(); });
				new ButtonComponent(this.contentEl).setButtonText("取消").onClick(() => { resolve(false); this.close(); });
			}
			onClose() { this.contentEl.empty(); }
		})(app);
		modal.onClose = () => { resolve(false); modal.contentEl.empty(); };
		modal.open();
	});
}
