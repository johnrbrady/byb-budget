import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import packageJson from "../package.json";

const root = path.resolve(process.cwd());
const appDir = path.join(root, "truenas-app", "ix-dev", "community", "byb-budget");

function pngDimensions(file) {
  const data = fs.readFileSync(file);
  expect(data.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

test("PWA manifest names real square any and maskable icons", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "public", "manifest.json"), "utf8"));
  expect(manifest.icons).toHaveLength(4);
  expect(new Set(manifest.icons.map((icon) => icon.src)).size).toBe(4);

  for (const icon of manifest.icons) {
    expect(["any", "maskable"]).toContain(icon.purpose);
    const declared = Number(icon.sizes.split("x")[0]);
    expect(pngDimensions(path.join(root, "public", icon.src.slice(1)))).toEqual({ width: declared, height: declared });
  }
});

test("TrueNAS community package is complete and pinned to the release image", () => {
  // Mirrors upstream truenas/apps, which carries no app_migrations.yaml for
  // this app (re-synced 2026-11-30, OPEN-009).
  const required = [
    "app.yaml",
    "item.yaml",
    "ix_values.yaml",
    "questions.yaml",
    "README.md",
    path.join("templates", "docker-compose.yaml"),
    path.join("templates", "test_values", "basic-values.yaml"),
  ];
  for (const file of required) expect(fs.existsSync(path.join(appDir, file))).toBe(true);

  const app = yaml.load(fs.readFileSync(path.join(appDir, "app.yaml"), "utf8"));
  const values = yaml.load(fs.readFileSync(path.join(appDir, "ix_values.yaml"), "utf8"));
  const questions = yaml.load(fs.readFileSync(path.join(appDir, "questions.yaml"), "utf8"));
  const testValues = yaml.load(fs.readFileSync(path.join(appDir, "templates", "test_values", "basic-values.yaml"), "utf8"));
  const template = fs.readFileSync(path.join(appDir, "templates", "docker-compose.yaml"), "utf8");

  // The in-repo package is a validation copy; upstream truenas/apps is the
  // catalog's source of truth and moves on its own schedule (review F-37), so
  // it is not tied to package.json, which now changes every release (F-08).
  // It must still agree with itself: the version it claims is the image it pins.
  expect(app).toMatchObject({ name: "byb-budget", train: "community" });
  expect(app.app_version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(values.images.image).toEqual({ repository: "ghcr.io/johnrbrady/byb-budget", tag: app.app_version });
  expect(questions.groups.map((group) => group.name)).toEqual(expect.arrayContaining([
    "Network Configuration", "Storage Configuration", "Resources Configuration",
  ]));
  expect(testValues).toMatchObject({ byb: { session_ttl_hours: 72 }, run_as: { user: 568, group: 568 } });
  expect(template).toContain("c1.set_user");
  expect(template).toContain('c1.add_storage(values.consts.data_path, values.storage.data)');
  expect(template).toContain('c1.healthcheck.set_test("wget"');
  expect(template).toContain('"path": "/api/health"');
  expect(template).not.toContain('"path": "/api/users"');
  expect(template).toContain("tpl.portals.add");
});

test("interim TrueNAS updater discovers instances and recreates instead of restarting", () => {
  const updater = fs.readFileSync(path.join(root, "update-truenas.sh"), "utf8");
  expect(updater).toContain("com.docker.compose.project.config_files");
  expect(updater).toContain('up -d --force-recreate --pull always');
  expect(updater).toContain("TARGET_IMAGE_ID");
  expect(updater).toContain("byb-backup.sh");
  expect(updater).not.toMatch(/docker\s+restart/);
  expect(updater).not.toContain("ix-byb-aleem-byb-aleem-1");
});

test("each release has its own version and CI refuses to republish one", () => {
  expect(packageJson.version).toMatch(/^\d+\.\d+\.\d+$/);
  const workflow = yaml.load(fs.readFileSync(path.join(root, ".github", "workflows", "docker-publish.yml"), "utf8"));
  const testSteps = workflow.jobs.test.steps.map((step) => step.run || "");
  expect(testSteps).toContain("npm audit --omit=dev --audit-level=high");
  const publish = workflow.jobs["build-and-push"].steps;
  const guard = publish.findIndex((step) => (step.run || "").includes("docker manifest inspect"));
  const push = publish.findIndex((step) => step.uses?.startsWith("docker/build-push-action"));
  expect(guard).toBeGreaterThan(-1);
  expect(guard).toBeLessThan(push);
  expect(publish[push].with["build-args"]).toContain("GIT_COMMIT=");
});

test("the runtime image needs no front-end packages and checks its own health", () => {
  for (const name of ["react", "react-dom", "exceljs"]) {
    expect(packageJson.dependencies).not.toHaveProperty(name);
    expect(packageJson.devDependencies).toHaveProperty(name);
  }
  const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
  expect(dockerfile).toMatch(/ARG GIT_COMMIT/);
  expect(dockerfile).toContain("ENV GIT_COMMIT=${GIT_COMMIT}");
  expect(dockerfile).toMatch(/HEALTHCHECK[\s\S]*\/api\/health/);
  expect(dockerfile).toContain("reset-owner.js");
  expect(dockerfile).not.toMatch(/^USER /m);
  // The build stage must not run from /app: the project's own app/ folder (the
  // iPhone app's page) then replaces the web page in the image (8 Dec 2026).
  const buildStage = dockerfile.slice(dockerfile.indexOf("AS build"), dockerfile.indexOf("Stage 2"));
  expect(buildStage).toMatch(/^WORKDIR \/build\r?$/m);
  expect(dockerfile).toContain("COPY --from=build /build/dist ./dist");
});

test("the compose file runs unprivileged and read-only", () => {
  const compose = yaml.load(fs.readFileSync(path.join(root, "docker-compose.yml"), "utf8")).services.byb;
  expect(compose).toMatchObject({ user: "568:568", read_only: true, cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"] });
});

test("the service worker caches only good pages and drops the old cache", () => {
  const sw = fs.readFileSync(path.join(root, "public", "sw.js"), "utf8");
  expect(sw).toContain('const CACHE_NAME = "byb-static-v3"');
  expect(sw).toContain("if (res.ok) {");
  expect(sw).toContain("keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))");
});

// The iPhone app goes to TestFlight under the listing the earlier Expo shell
// made (John, 9 Dec 2026). The ID is set in two places, and a mismatch would
// sign the app for one ID and upload it as another.
test("the iPhone app uses the TestFlight listing's bundle ID everywhere", () => {
  const cap = JSON.parse(fs.readFileSync(path.join(root, "capacitor.config.json"), "utf8"));
  expect(cap.appId).toBe("au.com.bradyoffice.byb");
  const pbx = fs.readFileSync(path.join(root, "ios", "App", "App.xcodeproj", "project.pbxproj"), "utf8");
  const ids = [...pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1]);
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids)).toEqual(new Set([cap.appId]));
});
