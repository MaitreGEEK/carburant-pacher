// build.js
await Bun.build({
	entrypoints: ["./public/app.js"],
	outdir: "./public",
	naming: "[dir]/app.bundle.js",
	minify: true,
	target: "browser",
});
console.log("Build OK");
