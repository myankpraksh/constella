import { Clerk } from "@clerk/clerk-js";
import { ClerkUI } from "@clerk/ui/entry";
import "./styles.css";
import "./a11y.css";

const demoUrl = import.meta.env.VITE_CONSTELLA_DEMO_URL || "https://marvelous-porpoise-859.convex.site/reels/hermes-1783849165258-07b8e1ea-v1";
const telegramUrl = import.meta.env.VITE_TELEGRAM_URL || "https://t.me/mayankcrewbot";
const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

document.querySelectorAll("[data-demo-link]").forEach((link) => link.setAttribute("href", demoUrl));
document.querySelectorAll("[data-telegram-link]").forEach((link) => link.setAttribute("href", telegramUrl));

const signInButton = document.getElementById("sign-in-button");
const getStartedButton = document.getElementById("get-started-button");
const finalSignupButton = document.getElementById("final-signup-button");
const profileButton = document.getElementById("profile-button");
const userButton = document.getElementById("user-button");
const workspace = document.getElementById("workspace");
const toast = document.getElementById("auth-toast");

const appearance = {
  variables: {
    colorPrimary: "#2563FF",
    colorText: "#0B132B",
    colorBackground: "#F7F8FA",
    borderRadius: "1rem",
    fontFamily: "Inter, sans-serif",
  },
};

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("toast-visible");
  window.setTimeout(() => toast.classList.remove("toast-visible"), 3600);
}

function configureAuthUnavailable(message) {
  document.documentElement.dataset.clerk = "unavailable";
  [signInButton, getStartedButton, finalSignupButton].forEach((button) => {
    button.addEventListener("click", () => showToast(message));
  });
}

if (!publishableKey) {
  configureAuthUnavailable("Sign-up is temporarily unavailable.");
} else {
  try {
    const clerk = new Clerk(publishableKey);
    await clerk.load({ ui: { ClerkUI } });
    document.documentElement.dataset.clerk = "ready";

    const openSignUp = () => clerk.openSignUp({ appearance });
    signInButton.addEventListener("click", () => clerk.openSignIn({ appearance }));
    getStartedButton.addEventListener("click", () => clerk.user ? workspace.scrollIntoView({ behavior: "smooth" }) : openSignUp());
    finalSignupButton.addEventListener("click", () => clerk.user ? workspace.scrollIntoView({ behavior: "smooth" }) : openSignUp());
    profileButton.addEventListener("click", () => clerk.openUserProfile({ appearance }));

    const syncIdentity = () => {
      const user = clerk.user;
      signInButton.hidden = Boolean(user);
      userButton.replaceChildren();
      if (user) {
        clerk.mountUserButton(userButton, { appearance, showName: false });
        workspace.hidden = false;
        const name = user.firstName || user.username || user.primaryEmailAddress?.emailAddress?.split("@")[0];
        document.getElementById("workspace-greeting").textContent = name ? `Welcome, ${name}.` : "Welcome to Constella.";
      } else {
        workspace.hidden = true;
      }
    };

    syncIdentity();
    clerk.addListener(syncIdentity);
  } catch (error) {
    console.error("Constella sign-up initialization failed.", error);
    configureAuthUnavailable("Sign-up is temporarily unavailable. Open Telegram to try the live assistant.");
  }
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => entry.isIntersecting && entry.target.classList.add("revealed"));
}, { threshold: 0.12 });
document.querySelectorAll(".feature-card, .process-grid article, .proof-card").forEach((element) => observer.observe(element));
