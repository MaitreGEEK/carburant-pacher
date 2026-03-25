const pkg = await Bun.file("package.json", "utf-8").json();
let version = pkg.version;

// Vérifie et enlève le "v" s'il est présent
if (version.startsWith("v")) {
	version = version.substring(1);
} else {
	console.log(
		"Warning: version does not start with 'v', using as-is:",
		version,
	);
}

const gradlePath = "android/app/build.gradle";
const gradleFile = Bun.file(gradlePath, "utf-8");
let gradle = await gradleFile.text();

// versionName
gradle = gradle.replace(/versionName ".*"/, `versionName "${version}"`);

// versionCode auto
const versionCode = version.split(".").reduce((a, b) => a * 100 + +b);
gradle = gradle.replace(/versionCode \d+/, `versionCode ${versionCode}`);

await gradleFile.write(gradle);

console.log("Version synced:", version);
