import { styleText } from "node:util";

// Colors for text formatting
type ColorName = Exclude<Parameters<typeof styleText>[0], readonly unknown[]>;

const createColors = () => {
	return new Proxy({} as Record<ColorName, (text: string) => string>, {
		get(_, prop) {
			return (text: string) => styleText(prop as ColorName, text);
		},
	});
};

const COLORS = createColors();

// Available templates
type Template = {
	name: string;
	display: string;
	color: (str: string) => string;
	coreUtilsArgs: string[];
	variants?: Variant[];
};
type Variant = { name: string; display: string; color: (str: string) => string; coreUtilsArgs: string[] };

const TEMPLATES: Template[] = [
	{
		name: "lib",
		display: "Library",
		color: COLORS.yellow,
		coreUtilsArgs: ["--prettier=oxc,yaml", "--eslint", "--husky"],
	},
	{
		name: "nuxt",
		display: "Nuxt app",
		color: COLORS.green,
		coreUtilsArgs: ["--prettier=oxc", "--eslint", "--husky"],
		variants: [
			{
				name: "nuxt",
				display: "Without Stylelint",
				color: COLORS.green,
				coreUtilsArgs: ["--prettier=oxc", "--eslint", "--husky"],
			},
			{
				name: "nuxt-stylelint",
				display: "With Stylelint",
				color: COLORS.magenta,
				coreUtilsArgs: ["--prettier=oxc", "--eslint", "--stylelint", "--husky"],
			},
			{
				name: "nuxt-tailwind",
				display: "Maybe let's pick Tailwind!?",
				color: COLORS.cyan,
				coreUtilsArgs: ["--prettier=oxc,tailwind", "--eslint", "--husky"],
			},
		],
	},
];

// Message for help argument
const getTemplateList = () =>
	TEMPLATES.map((t) => {
		const variants = t.variants ? ` (${t.variants.map((v) => v.color(v.name)).join(", ")})` : "";
		return `  ${t.color(t.name.padEnd(10))}${variants}`;
	}).join("\n");

const HELP_MESSAGE = `\
Usage: create-timbic [OPTION]... [DIRECTORY]

Create a new project with Typescript. Inspired by create-vite scaffolder.
When running in a TTY, the CLI will start in interactive mode.

Options:
  -t, --template NAME                   use a specific template
  -i, --immediate / --no-immediate      install dependencies
  --overwrite                           remove existing files if target directory is not empty
  --interactive / --no-interactive      force interactive / non-interactive mode
  -h, --help                            display this help message

Available templates:
${getTemplateList()}
`;

export { TEMPLATES, HELP_MESSAGE, COLORS };
