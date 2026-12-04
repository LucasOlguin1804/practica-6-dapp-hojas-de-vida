// Forma pública del usuario (interfaces §7). El CI solo se devuelve al propio usuario.
export const toUsuario = (u) => ({
  id: u.id, ci: u.ci, nombres: u.nombres, apellidos: u.apellidos, email: u.email, rol: u.rol,
  esArbitro: !!u.es_arbitro, wallet: u.wallet ?? null, walletVinculadaEn: u.wallet_vinculada_en ?? null,
});
