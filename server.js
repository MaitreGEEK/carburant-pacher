const server = Bun.serve({
	port: process.env.PORT || 3000,

	routes: {
		"/index.html": Bun.file("./public/index.html"),
		"/about.html": Bun.file("./public/about.html"),
		"/contact.html": Bun.file("./public/contact.html"),
		"/privacy.html": Bun.file("./public/privacy.html"),
		//"/app.js": Bun.file("./public/app.js"),
		"/style.css": Bun.file("./public/style.css"),
		"/manifest.json": Bun.file("./public/manifest.json"),
		"/favicon.ico": Bun.file("./public/favicon.ico"),
		"/app.bundle.js": Bun.file("./public/app.bundle.js"),
		"/.well-known/assetlinks.json": Bun.file(
			"./public/.well-known/assetlinks.json",
		),

		"/*": Response.redirect("/index.html", 301),
	},

	error(err) {
		console.error(err);
		return new Response("Internal Server Error", { status: 500 });
	},
});

console.log(`🚀 carburant-pacher on ${server.url}`);
