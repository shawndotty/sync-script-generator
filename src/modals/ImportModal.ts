import { App, FuzzySuggestModal, TFile } from "obsidian";

export class ImportModal extends FuzzySuggestModal<TFile> {
	onChoose: (file: TFile) => void;
	private allVault = false;

	constructor(app: App, onChoose: (file: TFile) => void, _extraFilter?: string[], private templateFolder = "") {
		super(app);
		this.onChoose = onChoose;
		this.setPlaceholder("优先显示模板目录；可切换搜索全库 Markdown");
	}

	async onOpen() {
		await super.onOpen();
		const toggle = this.modalEl.createEl("button", { text: this.allVault ? "仅显示模板目录" : "搜索全库 Markdown" });
		toggle.addClass("mod-muted");
		toggle.onclick = () => {
			this.allVault = !this.allVault;
			toggle.setText(this.allVault ? "仅显示模板目录" : "搜索全库 Markdown");
			this.inputEl.dispatchEvent(new Event("input"));
		};
	}

	getItems(): TFile[] {
		const files = this.app.vault.getFiles().filter((file) => file.extension === "md"
			&& !file.path.includes("/.ssg-backups/") && !file.path.startsWith(".ssg-backups/")
			&& !file.path.startsWith(`${this.app.vault.configDir}/`));
		if (this.allVault || !this.templateFolder) return files;
		const prefix = this.templateFolder.replace(/\/$/, "") + "/";
		return files.filter((file) => file.path.startsWith(prefix));
	}

	getItemText(file: TFile): string { return file.path; }
	onChooseItem(file: TFile, _evt: MouseEvent | KeyboardEvent) { this.onChoose(file); }
}
