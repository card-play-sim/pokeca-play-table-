'use strict';
// Keep the research and adoption safety checks in the existing offline CI.
const {execFileSync}=require('node:child_process');
for(const file of ['test-learn-from-experience.cjs','test-shared-learning-priority.mjs','test-approved-runtime.mjs','test-registration.mjs'])execFileSync(process.execPath,['research/shared-learning/'+file],{stdio:'inherit'});
