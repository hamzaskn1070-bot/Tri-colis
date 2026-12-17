// Connexion des livreurs et partage des tournées (Supabase).
// La clé "publishable" est publique : ce sont les règles d'accès de la base qui protègent les données.
const BASE = "https://uggmiksboquqguwlnlxp.supabase.co";
const CLE = "sb_publishable_ae0TAmj8OtuO3_NG77erbA_TH4U5bj2";

document.head.insertAdjacentHTML("beforeend", `<style>
 body:not(.connecte) > :not(header):not(#connexion){display:none!important}
 body.connecte #connexion{display:none}
 #compte{display:flex;gap:8px;align-items:center;justify-content:space-between}
 #compte button{width:auto;margin:0;padding:8px 12px;background:#fff;color:var(--fonce);border:2px solid var(--vert)}
 body.livreur #onglets,body.livreur section:not(#sectionCarte):not(.liste),body.livreur #vider,
 body.livreur select,body.livreur #envoi,body:not(.connecte) #envoi{display:none!important}
 body.livreur #sectionCarte{display:block!important}
</style>`);
$("liste").closest("section").classList.add("liste");
document.querySelector("header").insertAdjacentHTML("afterend", `
<form id="connexion" style="background:#fff;border-radius:18px;padding:16px">
  <h2>Portail coursier</h2>
  <label>Identifiant<input id="identifiant" autocapitalize="characters" autocomplete="username" placeholder="CRL001" required></label>
  <label>Code PIN<input id="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
  <button>Se connecter</button>
  <p id="infoConnexion" role="status"></p>
</form>
<div id="compte" hidden><b id="qui"></b><small id="nuage"></small><button id="actualiser" type="button">Actualiser</button><button id="sortir" type="button">Déconnexion</button></div>
<div id="envoi"><button id="envoyer" type="button">📤 Envoyer les tournées aux livreurs</button><p id="infoEnvoi" role="status"></p></div>`);
$("dispatch").before($("envoi"));

let session = null, recu = "";
try { session = JSON.parse(localStorage.getItem("session")); } catch (e) {}
const garder = () => { try { localStorage.setItem("session", JSON.stringify(session)); } catch (e) {} };

async function appel(chemin, corps, jeton, plus = {}) {
  const r = await fetch(BASE + chemin, { method: corps ? "POST" : "GET",
    headers: { apikey: CLE, "Content-Type": "application/json", ...(jeton && { Authorization: "Bearer " + jeton }), ...plus },
    body: corps && JSON.stringify(corps) });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error("Erreur " + r.status), { statut: r.status });
  return t ? JSON.parse(t) : null;
}
function memoriser(j) {
  session = { ...session, jeton: j.access_token, renouveler: j.refresh_token, fin: Date.now() + (j.expires_in - 60) * 1000 };
  garder();
}
// appel avec le jeton de la personne connectée, renouvelé s'il a expiré
async function base(chemin, corps, plus) {
  if (Date.now() > session.fin) {
    try { memoriser(await appel("/auth/v1/token?grant_type=refresh_token", { refresh_token: session.renouveler })); }
    catch (e) { if (e.statut === 400 || e.statut === 401) sortir(); throw e; }
  }
  return appel(chemin, corps, session.jeton, plus);
}

function ouvrir() {
  document.body.classList.add("connecte");
  const livreur = session.role === "livreur";
  document.body.classList.toggle("livreur", livreur);
  $("compte").hidden = false;
  $("actualiser").hidden = !livreur;
  $("qui").textContent = session.identifiant.toUpperCase() + (livreur ? " · Tournée " + session.tournee : " · Responsable");
  if (livreur) { depot = false; appliquerMode(); recevoir(); }
  else synchroniser();
  if (carte) carte.invalidateSize();
}
function sortir() {
  if (session?.role === "livreur") { colis = []; afficherListe(); }
  session = null; recu = ""; pret = false;
  try { localStorage.removeItem("session"); } catch (e) {}
  document.body.classList.remove("connecte", "livreur");
  $("compte").hidden = true;
}

$("connexion").onsubmit = async e => {
  e.preventDefault();
  const id = $("identifiant").value.trim().toLowerCase();
  $("infoConnexion").textContent = "Connexion…";
  try {
    const j = await appel("/auth/v1/token?grant_type=password", { email: id + "@neargo.invalid", password: $("pin").value });
    session = {}; memoriser(j);
    const [profil] = await base("/rest/v1/profils?select=identifiant,role,tournee");
    if (!profil) { sortir(); $("infoConnexion").textContent = "Ce compte n'a pas encore de rôle."; return; }
    Object.assign(session, profil); garder();
    $("pin").value = ""; $("infoConnexion").textContent = "";
    ouvrir();
  } catch (err) {
    sortir();
    $("infoConnexion").textContent = err.statut === 400 ? "Identifiant ou code PIN incorrect."
      : err.statut === 429 ? "Trop d'essais. Attendez quelques minutes." : "Connexion impossible. Vérifiez le réseau.";
  }
};
$("sortir").onclick = sortir;

// ----- Responsable : liste sauvegardée en ligne, pour continuer sur un autre téléphone -----
let pret = false, minuteur = null;
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch (e) { return defaut; } };
const ecrire = (cle, v) => { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) {} };
const nuage = t => { $("nuage").textContent = t; };
const heure = d => new Date(d).toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
window.sauverEnLigne = () => {
  if (session?.role !== "responsable" || !pret) return;
  ecrire("aSauver", true);
  nuage("☁️ …");
  clearTimeout(minuteur);
  minuteur = setTimeout(envoyerSauvegarde, 2000);
};
async function envoyerSauvegarde() {
  try {
    const [r] = await base("/rest/v1/sauvegarde?on_conflict=id", { id: 1, donnees: { colis, depart }, maj: new Date().toISOString() },
      { Prefer: "resolution=merge-duplicates,return=representation" });
    ecrire("aSauver", false); ecrire("majConnue", r.maj);
    nuage("☁️ sauvegardé " + heure(r.maj));
  } catch (e) { nuage("☁️ hors ligne, sauvegarde plus tard"); }
}
async function synchroniser() {
  if (session?.role !== "responsable") return;
  try {
    const [r] = await base("/rest/v1/sauvegarde?select=donnees,maj&id=eq.1");
    pret = true;
    if (lire("aSauver", false) && colis.length) return envoyerSauvegarde(); // ce téléphone a du neuf
    if (r && r.maj !== lire("majConnue", null)) {
      colis = r.donnees.colis || [];
      if (r.donnees.depart) { depart = r.donnees.depart; ecrire("depart", depart); }
      ecrire("majConnue", r.maj); ecrire("aSauver", false);
      filtre = null; pret = false; afficherListe(); pret = true;
      nuage("☁️ " + colis.length + " colis récupérés (" + heure(r.maj) + ")");
    } else nuage(r ? "☁️ à jour" : "");
  } catch (e) { pret = true; nuage("☁️ hors ligne"); }
}
window.addEventListener("online", () => { if (lire("aSauver", false)) envoyerSauvegarde(); });

// livreur : sa tournée
async function recevoir() {
  if (session?.role !== "livreur") return;
  try {
    const lignes = await base("/rest/v1/colis?select=tournee,ordre,adresse,cp,lat,lon&order=ordre");
    const nouveau = JSON.stringify(lignes);
    if (nouveau === recu) return;
    recu = nouveau;
    const point = lignes.find(l => l.ordre === -1);
    if (point) depart = { lat: point.lat, lon: point.lon, nom: "Dépôt" };
    colis = lignes.filter(l => l.ordre !== -1).map(l => ({ adresse: l.adresse, cp: l.cp, tournee: l.tournee, ordre: l.ordre,
      cherche: true, ...(l.lat != null && { lat: l.lat, lon: l.lon }) }));
    filtre = null;
    afficherListe();
    // trajet par la route, avec km et durée de la tournée
    if (depart && colis.length) $("optimiser").click();
    else $("infoOrdre").textContent = depart ? "" : "Durée non calculée : le responsable doit renvoyer la tournée.";
  } catch (e) {} // sans réseau, la dernière liste reste affichée
}
$("actualiser").onclick = () => { recu = ""; recevoir(); };
setInterval(recevoir, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { recevoir(); if (!lire("aSauver", false)) synchroniser(); } });

// responsable : envoyer les tournées
let envoye = false;
async function envoyer() {
  const info = t => { $("infoEnvoi").textContent = t; };
  const repartis = colis.filter(c => c.tournee);
  if (!repartis.length) return info("Créez d'abord les tournées.");
  const lignes = [];
  for (const n of new Set(repartis.map(c => c.tournee))) {
    const groupe = repartis.filter(c => c.tournee === n);
    const liste = groupe.every(c => c.ordre !== undefined) ? [...groupe].sort((a, b) => a.ordre - b.ordre)
      : depart ? ordonner(groupe.filter(position)).concat(groupe.filter(c => !position(c))) : groupe;
    liste.forEach((c, i) => lignes.push({ tournee: n, ordre: i, adresse: c.adresse, cp: c.cp, lat: c.lat ?? null, lon: c.lon ?? null }));
    if (depart) lignes.push({ tournee: n, ordre: -1, adresse: "DÉPÔT", cp: trouverCP(depart.nom || "") || 1000, lat: depart.lat, lon: depart.lon });
  }
  info("Envoi…");
  try {
    await base("/rest/v1/rpc/publier", { lignes });
    envoye = true;
    info(lignes.length + " colis envoyés à " + new Date().toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" }) + ".");
  } catch (e) { info("Envoi impossible. Vérifiez le réseau et réessayez."); }
}
$("envoyer").onclick = envoyer;
// après un changement de livreur, les téléphones sont mis à jour
document.addEventListener("change", e => {
  if (envoye && session?.role === "responsable" && e.target.matches("#dispatch select, .leaflet-popup select")) setTimeout(envoyer, 100);
}, true);

if (session?.role) ouvrir();
