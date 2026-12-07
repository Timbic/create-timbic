import path from "node:path";
import fs from "node:fs";
import * as prompts from "@clack/prompts";
import mri from "mri";
import { spawnSync } from "cross-spawn-esm";
import { TEMPLATES, HELP_MESSAGE, COLORS } from "./utils";

// Arguments from cli
const args = mri<{
	template?: string;
	help?: boolean;
	overwrite?: boolean;
	immediate?: boolean;
	interactive?: boolean;
}>(process.argv.slice(2), {
	string: ["template"],
	boolean: ["overwrite", "interactive", "help", "immediate"],
	alias: { t: "template", h: "help", i: "immediate" },
});

// Main function
const init = async () => {
	if (args.help) return console.log(HELP_MESSAGE);

	const isInteractive = args.interactive ?? process.stdin.isTTY;

	const cancel = () => prompts.cancel("Operation cancelled");

	// 1. Get project name and target dir
	const formatTargetDir = (targetDir: string) =>
		targetDir
			.trim()
			.replace(/[<>:"\\|?*]/g, "")
			.replace(/\/+$/g, "");

	let targetDir = formatTargetDir(String(args._[0] ?? ""));
	if (!targetDir) {
		const defaultName = "my-app";
		if (isInteractive) {
			const projectName = await prompts.text({
				message: "Project name:",
				defaultValue: defaultName,
				placeholder: defaultName,
				validate: (value) => (!value || formatTargetDir(value) ? undefined : "Invalid project name"),
			});
			if (prompts.isCancel(projectName)) return cancel();
			targetDir = formatTargetDir(projectName);
		} else {
			targetDir = defaultName;
		}
	}

	// 2. Handle directory if exist and not empty
	const files = fs.existsSync(targetDir) ? fs.readdirSync(targetDir) : [];
	if (files.some((file) => file !== ".git")) {
		let overwrite: "yes" | "no" | "ignore" = args.overwrite ? "yes" : "no";
		if (!args.overwrite && isInteractive) {
			const result = await prompts.select({
				message:
					(targetDir === "." ? "Current directory" : `Target directory "${targetDir}"`) +
					` is not empty. Please choose how to proceed:`,
				options: [
					{ label: "Cancel operation", value: "no" },
					{ label: "Remove existing files and continue", value: "yes" },
					{ label: "Ignore files and continue", value: "ignore" },
				],
			});
			if (prompts.isCancel(result)) return cancel();
			overwrite = result;
		}

		if (overwrite === "yes") {
			for (const file of files) {
				if (file !== ".git") fs.rmSync(path.join(targetDir, file), { recursive: true, force: true });
			}
		} else if (overwrite === "no") return cancel();
	}

	// 3. Get package name
	const isValidPackageName = (name: string) => /^(?:@[a-z\d*~-][a-z\d*._~-]*\/)?[a-z\d~-][a-z\d._~-]*$/.test(name);

	const toValidPackageName = (name: string) =>
		name
			.trim()
			.toLowerCase()
			.replace(/\s+/g, "-")
			.replace(/^[._]/, "")
			.replace(/[^a-z\d~-]+/g, "-");

	let packageName = path.basename(path.resolve(targetDir));
	if (!isValidPackageName(packageName)) {
		if (isInteractive) {
			const result = await prompts.text({
				message: "Package name:",
				defaultValue: toValidPackageName(packageName),
				placeholder: toValidPackageName(packageName),
				validate: (dir) => (dir && !isValidPackageName(dir) ? "Invalid package.json name" : undefined),
			});
			if (prompts.isCancel(result)) return cancel();
			packageName = result;
		} else {
			packageName = toValidPackageName(packageName);
		}
	}

	// 4. Choose a template and variant
	let template = args.template ?? "";
	if (args.template && !TEMPLATES.some((t) => t.name === template || t.variants?.some((v) => v.name === template))) {
		prompts.log.warn(`"${template}" isn't a valid template.`);
		template = "";
	}

	if (!template) {
		if (isInteractive) {
			const result = await prompts.select({
				message: "Select a template:",
				options: TEMPLATES.map((t) => ({
					value: t,
					label: t.color(t.display),
				})),
			});
			if (prompts.isCancel(result)) return cancel();

			// Select a variant if exist
			if (result.variants) {
				const variant = await prompts.select({
					message: "Select a variant:",
					options: result.variants.map((v) => ({
						value: v.name,
						label: v.color(v.display),
					})),
				});
				if (prompts.isCancel(variant)) return cancel();
				template = variant;
			} else {
				template = result.name;
			}
		} else {
			template = "nuxt";
		}
	}

	// 5. Ask about additional tools
	let tools: "no" | "yes" | "select" = "no";
	if (isInteractive) {
		const result = await prompts.select({
			message: "Add additional tools with @timbic/core-utils?",
			options: [
				{ value: "no", label: "No, skip" },
				{ value: "yes", label: "Yes, add automatically" },
				{ value: "select", label: "Yes, but let me choose" },
			],
		});
		if (prompts.isCancel(result)) return cancel();
		tools = result;
	}

	// 6. Ask about immediate install and package manager
	const pkgManager = process.env.npm_config_user_agent?.split("/")[0] || "npm";

	const immediate =
		args.immediate ??
		(isInteractive
			? await prompts.confirm({
					message: `Install dependencies with ${pkgManager} and start now?`,
				})
			: false);
	if (prompts.isCancel(immediate)) return cancel();

	// 7. Create directory for templates and copy the files
	const cwd = process.cwd();
	const root = path.join(cwd, targetDir);
	fs.mkdirSync(root, { recursive: true });
	prompts.log.step(`Scaffolding project in ${root}...`);

	const templateDir = new URL(`../template-${template}/`, import.meta.url);

	const copy = (src: URL, dest: string) => {
		if (fs.statSync(src).isDirectory()) {
			fs.mkdirSync(dest, { recursive: true });
			for (const file of fs.readdirSync(src)) copy(new URL(file, src.href + "/"), path.join(dest, file));
		} else {
			fs.copyFileSync(src, dest);
		}
	};

	for (const file of fs.readdirSync(templateDir)) {
		const src = new URL(file, templateDir);
		const dest = path.join(root, file === "_gitignore" ? ".gitignore" : file);

		if (file === "package.json") {
			const pkg = JSON.parse(fs.readFileSync(src, "utf-8"));
			pkg.name = packageName;
			fs.writeFileSync(dest, JSON.stringify(pkg, null, 4) + "\n");
		} else if (file === "pnpm-workspace.yaml") {
			if (pkgManager === "pnpm") {
				copy(src, dest);
			}
		} else {
			copy(src, dest);
		}
	}

	// 8. Add additional tools with @timbic/core-utils
	const findTemplate = (name: string) => {
		for (const template of TEMPLATES) {
			const variant = template.variants?.find((variant) => variant.name === name);
			if (variant) return variant;
			if (template.name === name) return template;
		}
	};

	if (tools !== "no") {
		const argv = tools === "yes" ? [".", ...(findTemplate(template)?.coreUtilsArgs ?? []), "--no-interactive"] : ["."];

		prompts.log.step("Adding additional tools with @timbic/core-utils...");
		try {
			const { init } = await import("@timbic/core-utils");
			await init({ cwd: root, argv });
		} catch {
			prompts.log.error("Failed to add additional tools with @timbic/core-utils");
		}
	}

	if (immediate) {
		prompts.log.step(`Installing dependencies with ${pkgManager}...`);
		const result = spawnSync(pkgManager, pkgManager === "yarn" ? [] : ["install"], {
			stdio: "inherit",
			cwd: root,
		});

		if (result.status !== 0) prompts.log.error(`Failed to install dependencies with ${pkgManager}`);
	}

	const cd = path.relative(cwd, root);
	prompts.outro(
		"Done, now run:" +
			(cd ? COLORS.green(`\n  cd ${cd.includes(" ") ? `"${cd}"` : cd}`) : "") +
			COLORS.green(`\n  ${pkgManager}${pkgManager === "yarn" ? "" : " install"}\n  ${pkgManager} run dev`),
	);
};

init();
