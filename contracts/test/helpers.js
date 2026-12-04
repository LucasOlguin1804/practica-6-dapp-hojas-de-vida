const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const E = {
  Registrada: 0, GarantiaDepositada: 1, PendienteAvales: 2, Certificada: 3, Contratada: 4,
  EnEvaluacion: 5, EnControversia: 6, Aprobada: 7, NoApta: 8, Fraudulenta: 9, Liquidada: 10, Cancelada: 11,
};
const R = { Ninguno: 0, Satisfactoria: 1, NoApta: 2, Fraude: 3 };

const X = ethers.parseEther("0.3");
const T = ethers.parseEther("0.1"); // aval = fianza = recompensa por garante
const H1 = ethers.keccak256(ethers.toUtf8Bytes("documento-v1"));
const H2 = ethers.keccak256(ethers.toUtf8Bytes("documento-v2"));
const HC = ethers.keccak256(ethers.toUtf8Bytes("competencias"));
const HE = ethers.keccak256(ethers.toUtf8Bytes("evidencia"));
const DIA = 86400;

const idHash = (ci) => ethers.keccak256(ethers.toUtf8Bytes("sal-test:" + ci));

async function baseFixture() {
  const s = await ethers.getSigners();
  const [deployer, arbitro, fondo, post, g1, g2, g3, contratante, g4, intruso] = s;
  const F = await ethers.getContractFactory("HojasDeVida");
  const c = await F.deploy(arbitro.address, fondo.address, deployer.address, X, 600, 120, 60, 30 * DIA);
  for (let i = 1; i <= 9; i++) {
    if (i === 2) continue; // el fondo de compensacion no es participante
    await c.registrarIdentidad(s[i].address, idHash(String(1000000 + i)));
  }
  return { c, s, deployer, arbitro, fondo, post, g1, g2, g3, contratante, g4, intruso };
}

// Postulante registra y deposita; sin garantes.
async function hvDepositada() {
  const f = await baseFixture();
  await f.c.connect(f.post).registrarHojaVida(H1);
  await f.c.connect(f.post).depositarGarantia(1, { value: X });
  return f;
}

async function avalar(c, id, g, hash = H1) {
  await c.connect(g).certificarCompetencias(id, hash, HC);
  await c.connect(g).depositarAval(id, { value: T });
}

async function hvCertificada() {
  const f = await hvDepositada();
  for (const g of [f.g1, f.g2, f.g3]) await f.c.connect(f.post).invitarGarante(1, g.address);
  for (const g of [f.g1, f.g2, f.g3]) await avalar(f.c, 1, g);
  return f;
}

async function hvContratada() {
  const f = await hvCertificada();
  await f.c.financiarPoolRecompensas({ value: ethers.parseEther("3") });
  await f.c.connect(f.contratante).contratarProfesional(1, DIA);
  return f;
}

// Custodia + saldos + pools vs balance real del contrato.
async function verificarInvariante(f, extraAddrs = []) {
  const { c } = f;
  const total = Number(await c.totalHojasVida());
  let suma = (await c.poolRecompensas()) + (await c.poolReservado());
  for (let id = 1; id <= total; id++) {
    const h = await c.obtenerHojaVida(id);
    suma += h.deposito + h.fianzaDenuncia;
    for (const a of await c.obtenerAvales(id)) suma += a.monto;
  }
  const direcciones = [...f.s.map((x) => x.address), ...extraAddrs];
  for (const d of direcciones) suma += await c.saldos(d);
  const balance = await ethers.provider.getBalance(await c.getAddress());
  return { suma, balance };
}

module.exports = {
  ethers, loadFixture, time, E, R, X, T, H1, H2, HC, HE, DIA, idHash,
  baseFixture, hvDepositada, hvCertificada, hvContratada, avalar, verificarInvariante,
};
