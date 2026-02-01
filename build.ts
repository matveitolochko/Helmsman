import * as esbuild from "esbuild";

async function main() {
    const release = Deno.args.includes("--release");
    const watch = Deno.args.includes("--watch");

    const ctx = await esbuild.context({
        entryPoints: ["src/vscode.ts"],
        bundle: true,
        format: "cjs",
        minify: release,
        sourcemap: !release,
        sourcesContent: false,
        platform: "node",
        outfile: ".build/extension.js",
        external: ["vscode"],
    });

    if (watch) {
        await ctx.watch();
        return;
    }

    if (release) {
        console.log("Building in release mode...");
    }

    await ctx.rebuild();
    await ctx.dispose();

    if (release) {
        await pkg();
    }
}

async function pkg() {
    console.log("Packaging for release...");

    let cwd = Deno.cwd().replace(/\\/g, '/');
    if (!cwd.endsWith('/')) cwd += '/';
    const build_dir = `${cwd}.build/`;

    const schemafile = "config.schema.json";
    const filecopy = Deno.copyFile(
        `${cwd}src/${schemafile}`,
        `${build_dir}${schemafile}`
    );
    const command = new Deno.Command(Deno.execPath(), {
        args: [
            "run", "npm:@vscode/vsce", "package",
            "--no-dependencies",
            "--out", build_dir
        ],
        stderr: "inherit",
        stdout: "inherit",
        stdin: "inherit",
        cwd,
    });
    const vsce = command.output();
    await Promise.all([filecopy, vsce]);
}

if (import.meta.main) {
    await main();
}
