// Relais entre l'application Tri colis et Kardinal (Cloudflare Workers).
// La clé reste ici, dans les "secrets" du Worker. Ne l'écrivez jamais dans ce fichier.
// Secrets à créer : KARDINAL_KEY (clé Kardinal) et CODE_EQUIPE (mot de passe de votre choix, 8 caractères ou plus)
const SITE = "https://hamzaskn1070-bot.github.io";
const API = "https://app.kardinal.ai/api/v2";

export default {
  async fetch(demande, env) {
    const entetes = {
      "Access-Control-Allow-Origin": SITE,
      "Access-Control-Allow-Headers": "Content-Type, X-Code-Equipe",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
    };
    const repondre = (corps, statut = 200) => Response.json(corps, { status: statut, headers: entetes });

    if (demande.method === "OPTIONS") return new Response(null, { headers: entetes });
    if (!env.KARDINAL_KEY || !env.CODE_EQUIPE) return repondre({ erreur: "Secrets manquants dans le relais." }, 500);
    if (demande.headers.get("X-Code-Equipe") !== env.CODE_EQUIPE) return repondre({ erreur: "Code d'équipe refusé." }, 401);

    const auth = { Authorization: "Bearer " + env.KARDINAL_KEY, "Content-Type": "application/json" };
    const url = new URL(demande.url);
    let reponse;

    if (demande.method === "POST") {
      const d = await demande.json();
      if (!d.arrets?.length || d.arrets.length > 500 || !(d.livreurs >= 1 && d.livreurs <= 10))
        return repondre({ erreur: "Demande incorrecte (500 arrêts et 10 livreurs au maximum)." }, 400);
      const depot = { lat: d.depart.lat, lon: d.depart.lon };
      const debut = new Date();
      const fin = new Date(debut.getTime() + 14 * 3600 * 1000);
      const plan = {
        tz: "Europe/Brussels",
        resources: Array.from({ length: d.livreurs }, (_, i) => ({
          id: "livreur-" + (i + 1),
          vehicleProfile: { type: "car" },
          workingTimeWindow: { begin: debut.toISOString(), end: fin.toISOString() },
          maxWorkingDuration: "PT10H",
          departure: depot,
          arrival: depot
        })),
        orders: d.arrets.map(a => ({
          id: "commande-" + a.id,
          stops: [{ type: "single", id: String(a.id), kind: "delivery",
            position: { lat: a.lat, lon: a.lon },
            operationDuration: "PT" + Math.round(a.secondes) + "S" }]
        })),
        objectives: ["maximizeMandatoryStops", "minimizeLargestTourDuration", "minimizeDistance"],
        maxOptimizationDuration: "PT30S"
      };
      reponse = await fetch(API + "/plans", { method: "POST", headers: auth, body: JSON.stringify(plan) });
    } else {
      const id = url.searchParams.get("id") || "";
      if (!/^[A-Za-z0-9_-]+$/.test(id)) return repondre({ erreur: "Plan inconnu." }, 400);
      reponse = await fetch(API + "/plans/" + id + "/solution", { headers: auth });
      if (reponse.status === 404) return repondre({ enCours: true });
    }

    const texte = await reponse.text();
    if (!reponse.ok) return repondre({ erreur: "Kardinal " + reponse.status + " : " + texte.slice(0, 300) }, 502);
    return repondre(JSON.parse(texte));
  }
};
