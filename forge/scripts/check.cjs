const { validate } = require("@forge/manifest");
validate().then(({ success, errors }) => {
  if (!success) {
    console.error(errors);
    process.exitCode = 1;
    return;
  }
  console.log("Forge manifest validated locally");
});
