// Set these public options only when a FutureCrop Firebase project is approved.
const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  appId: "",
};

window.FutureCropAuth = (() => {
  if (Object.values(firebaseConfig).some((value) => !value.trim())) {
    return { client: null, message: "Firebase configuration required. Sign-in is disabled." };
  }

  try {
    const app = window.firebase.initializeApp(firebaseConfig);
    return { client: app.auth() };
  } catch {
    return { client: null, message: "Firebase could not start. Sign-in is disabled." };
  }
})();

function disableLegacyAuthForm(form, googleButton, message) {
  form.addEventListener("submit", (event) => event.preventDefault());
  for (const control of form.elements) control.disabled = true;
  googleButton.disabled = true;
  message.textContent = window.FutureCropAuth?.message || "Firebase configuration required.";
  message.className = "message error";
  message.style.display = "block";
}
