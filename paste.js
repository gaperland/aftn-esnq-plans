const base = "https://api.github.com/repos/gaperland/aftn-esnq-plans/contents/data/desk_paste";
const requestHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28"
};

function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

const tokenInput = document.getElementById("token");
tokenInput.value = "";
addEventListener("pagehide", () => { tokenInput.value = ""; });

for (const key of ["es", "nq", "gc"]) {
  const symbol = key.toUpperCase();
  const plan = document.getElementById(key + "-plan");
  const time = document.getElementById(key + "-time");
  const save = document.getElementById(key + "-save");
  const status = document.getElementById(key + "-status");
  const url = base + "/" + key + ".txt";
  let sha;

  function displayPlanTime(body) {
    if (!body.trim()) {
      time.textContent = "No plan saved yet.";
      return;
    }
    try {
      const parsed = axPaste.parsePlan(body, symbol);
      time.textContent = `Plan time: ${parsed.date} · ${parsed.time} HKT`;
    } catch {
      time.textContent = "The saved plan has no valid HKT timestamp.";
    }
  }

  async function load() {
    const response = await fetch(url + "?ref=main", {
      headers: requestHeaders, cache: "no-store", credentials: "omit", redirect: "error"
    });
    if (!response.ok) throw new Error(`Could not load ${symbol} (GitHub HTTP ${response.status}).`);
    const file = await response.json();
    if (file.type !== "file" || file.encoding !== "base64" || !file.sha) throw new Error("Invalid GitHub file response.");
    sha = file.sha;
    const body = new TextDecoder().decode(Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0)));
    if (!plan.value) plan.value = body;
    displayPlanTime(body);
    save.disabled = false;
  }

  load().catch((error) => { time.textContent = error.message; });
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "Saving…";
    try {
      const token = tokenInput.value.trim();
      if (!token) throw new Error("Enter the GitHub token to save.");
      const body = axPaste.validatePlan(plan.value, symbol);
      const response = await fetch(url, {
        method: "PUT", credentials: "omit", redirect: "error",
        headers: { ...requestHeaders, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ message: `Update ${symbol} plan`, content: toBase64(body), branch: "main", sha })
      });
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new Error("GitHub did not authorize the save. Check the token and its Contents write permission.");
      }
      if (response.status === 409 || response.status === 422) {
        throw new Error("GitHub rejected the update. Copy your draft, reload, and review the latest plan before retrying.");
      }
      if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`);
      sha = (await response.json()).content.sha;
      displayPlanTime(body);
      status.textContent = "Saved to GitHub.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  });
}
