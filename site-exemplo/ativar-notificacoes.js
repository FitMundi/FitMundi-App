// FitMundi — botão "Receber avisos de cadastro" (só área do
// desenvolvedor). Chamar ativarNotificacoesDesenvolvedor(token) a
// partir de um TOQUE do usuário (o iPhone exige gesto + app adicionado
// à tela de início). O backend confere se a conta é desenvolvedor.
"use strict";

const FITMUNDI_API = "https://fitmundi-app.onrender.com";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function ativarNotificacoesDesenvolvedor(accessToken) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) ||
      !("Notification" in window))
    throw new Error("Este navegador não suporta notificação. No iPhone, " +
      "adicione o FitMundi à tela de início e abra pelo ícone.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Permissão de notificação negada. Libere nas " +
      "configurações do aparelho e tente de novo.");
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const keyRes = await fetch(
    `${FITMUNDI_API}/api/v1/developer/push/public-key`,
    { headers: { Authorization: `Bearer ${accessToken}` } });
  const keyData = await keyRes.json();
  if (!keyRes.ok || !keyData.configured)
    throw new Error(keyData.message ||
      "Notificação ainda não configurada no servidor (VAPID).");
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
  });
  const res = await fetch(
    `${FITMUNDI_API}/api/v1/developer/push/subscriptions`,
    { method: "POST",
      headers: { "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ subscription: subscription.toJSON(),
        userAgent: navigator.userAgent }) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Não foi possível ativar.");
  return data; // { subscribed: true, message: "..." }
}

async function desativarNotificacoesDesenvolvedor(accessToken) {
  const registration = await navigator.serviceWorker.getRegistration("/sw.js");
  const subscription = registration &&
    await registration.pushManager.getSubscription();
  if (subscription) {
    await fetch(`${FITMUNDI_API}/api/v1/developer/push/subscriptions`,
      { method: "DELETE",
        headers: { "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ endpoint: subscription.endpoint }) });
    await subscription.unsubscribe();
  }
  return { unsubscribed: true };
}
