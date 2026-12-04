import { App, FuzzySuggestModal, TFile } from "obsidian";
import { t } from "../lang/helpers";
import { matchTemplateScope, type TemplateScope } from "../models/template-scope";

export class ImportModal extends FuzzySuggestModal<TFile> {
	onChoose: (file: TFile) => void;
	private allVault = false;

	constructor(app: App, onChoose: (file: TFile) => void, private templateScope: TemplateScope, private templateFolder = "", private roots: string[] = []) {
		super(app);
		this.onChoose = onChoose;
		this.setPlaceholder(t("IMPORT_MODAL_PLACEHOLDER"));
	}

	async onOpen() {
		await super.onOpen();
		const toggle = this.modalEl.createEl("button", { text: this.allVault ? t("IMPORT_MODAL_TOGGLE_FOLDER") : t("IMPORT_MODAL_TOGGLE_ALL") });
		toggle.addClass("mod-muted");
		toggle.onclick = () => {
			this.allVault = !this.allVault;
			toggle.setText(this.allVault ? t("IMPORT_MODAL_TOGGLE_FOLDER") : t("IMPORT_MODAL_TOGGLE_ALL"));
			this.inputEl.dispatchEvent(new Event("input"));
		};
	}

	getItems(): TFile[] {
		const files = this.app.vault.getFiles().filter((file) => file.extension === "md"
			&& !file.path.includes("/.ssg-backups/") && !file.path.startsWith(".ssg-backups/")
			&& !file.path.startsWith(`${this.app.vault.configDir}/`));
		const inRoots = (file: TFile): boolean => this.roots.some((root) => {
			const normalized = root.replace(/\/$/, "");
			return normalized ? file.path.startsWith(`${normalized}/`) : true;
		});
		const scoped = this.allVault ? files
			: this.roots.length ? files.filter(inRoots)
			: !this.templateFolder ? files
			: files.filter((file) => file.path.startsWith(this.templateFolder.replace(/\/$/, "") + "/"));
		return scoped.filter((file) => matchTemplateScope(file.basename, this.templateScope));
	}

	getItemText(file: TFile): string { return file.path; }
	onChooseItem(file: TFile, _evt: MouseEvent | KeyboardEvent) { this.onChoose(file); }
}
