'use strict';
// Some tools read this repo's git history (deploy-drift's expected marker,
// the notebook-codebase file list). A zip of main has no .git, so tests
// that need history skip there with a reason instead of failing. CI always
// has a checkout, so they always run there.

const { hasGit } = require('../../tools/lib/repo.js');

const HAS_GIT = hasGit();
const NEEDS_GIT = { skip: HAS_GIT ? false : 'needs git history; this copy has no .git (a zip of main?)' };

module.exports = { HAS_GIT, NEEDS_GIT };
