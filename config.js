// Nastavení synchronizace přes Supabase.
// Hodnoty najdeš v Supabase: Project Settings → API (Data API).
// "anon public" klíč je veřejný a je v pořádku ho sem dát – data chrání pravidla v databázi (RLS).
// Když necháš obě hodnoty prázdné, aplikace funguje dál, jen ukládá data pouze v daném zařízení.
window.MAPA_CONFIG = {
  supabaseUrl: "",
  supabaseAnonKey: ""
};
