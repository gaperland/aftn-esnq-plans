# AX ES/NQ/GC Plan Paste

This public GitHub Pages site holds the latest published ES, NQ and GC AXPlan blocks. Only publish information intended for public viewing; updates and earlier versions are visible in Git history.

## Enable GitHub Pages

Push the initial files to `main`. In [Settings → Pages](https://github.com/gaperland/aftn-esnq-plans/settings/pages), choose **Deploy from a branch → main → / (root)**. The page address is `https://gaperland.github.io/aftn-esnq-plans/` once GitHub finishes deploying.

## Save a plan

Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with **Resource owner** `gaperland`, **Only select repositories** → `aftn-esnq-plans`, and **Repository permissions → Contents: Read and write**. Metadata read access is added automatically; leave other permissions unset. Use a short expiration and renew as needed. The token owner needs write access to the selected repo and must satisfy any organization approval and branch rules.

Open the page, enter the token once for that page session, and paste the complete `===PINE_LEVELS===` block in the matching ES, NQ or GC box. Select the matching **Save** button to commit the plan. For GC, paste the current Gold Desk format in one block, with all three expiration groups together when publishing option chains. The page does not persist the token and never sends it anywhere except GitHub's API. Do not paste the token into a plan, commit, or chat. Publishers can also use the Contents API directly: read the file's current SHA, then PUT the UTF-8 plan encoded as base64, with `sha`, `message`, and `branch: "main"`. Direct API clients must validate before saving; GitHub does not enforce the page's checks.

## Tony: read plans in AXPlan

In AX Tony v1.0.4 or later, set **ES/NQ site URL** to `https://gaperland.github.io/aftn-esnq-plans/` and allow access to `api.github.com`. No GitHub token or sign-in is needed. The extension reads plans directly from GitHub's Contents API so an update does not wait for Pages to redeploy. Starting in v1.0.9, GC checks this repository and Gold Desk, uses the newer valid plan by HKT DATE/TIME, and prefers this repository on ties. Amy can continue publishing on Gold Desk until Boss's box is retired.

## Local checks

```sh
node --test test/*.cjs
```
