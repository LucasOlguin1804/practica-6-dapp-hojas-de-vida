const { expect } = require("chai");
const {
  ethers, loadFixture, time, E, R, X, T, H1, H2, HC, HE, DIA, idHash,
  baseFixture, hvDepositada, hvCertificada, hvContratada, avalar, verificarInvariante,
} = require("./helpers");

describe("Constructor", () => {
  it("fija parametros y roles; rechaza direcciones y montos invalidos", async () => {
    const { c, deployer, arbitro, fondo } = await loadFixture(baseFixture);
    expect(await c.montoGarantia()).to.equal(X);
    expect(await c.montoAval()).to.equal(T);
    expect(await c.fianzaDenuncia()).to.equal(T);
    expect(await c.recompensaPorGarante()).to.equal(T);
    expect(await c.hasRole(await c.ARBITRO_ROLE(), arbitro.address)).to.equal(true);
    expect(await c.hasRole(await c.VERIFICADOR_ROLE(), deployer.address)).to.equal(true);
    const F = await ethers.getContractFactory("HojasDeVida");
    const z = ethers.ZeroAddress;
    await expect(F.deploy(z, fondo.address, deployer.address, X, 1, 1, 1, 2)).to.be.revertedWithCustomError(F, "DireccionInvalida");
    await expect(F.deploy(fondo.address, fondo.address, deployer.address, X, 1, 1, 1, 2)).to.be.revertedWithCustomError(F, "DireccionInvalida");
    await expect(F.deploy(arbitro.address, fondo.address, deployer.address, 0, 1, 1, 1, 2)).to.be.revertedWithCustomError(F, "MontoIncorrecto");
    await expect(F.deploy(arbitro.address, fondo.address, deployer.address, 10, 1, 1, 1, 2)).to.be.revertedWithCustomError(F, "MontoIncorrecto");
  });
});

describe("Anti-sybil", () => {
  it("wallet o identidad repetida revierte; solo VERIFICADOR registra", async () => {
    const { c, s, intruso } = await loadFixture(baseFixture);
    const nueva = ethers.Wallet.createRandom().address;
    await expect(c.registrarIdentidad(s[3].address, idHash("otra"))).to.be.revertedWithCustomError(c, "WalletYaRegistrada");
    await expect(c.registrarIdentidad(nueva, idHash("1000003"))).to.be.revertedWithCustomError(c, "IdentidadYaRegistrada");
    await expect(c.connect(intruso).registrarIdentidad(nueva, idHash("zzz")))
      .to.be.revertedWithCustomError(c, "AccessControlUnauthorizedAccount");
    await expect(c.registrarIdentidad(ethers.ZeroAddress, idHash("zzz"))).to.be.revertedWithCustomError(c, "DireccionInvalida");
    await expect(c.registrarIdentidad(nueva, idHash("zzz"))).to.emit(c, "IdentidadRegistrada").withArgs(nueva, idHash("zzz"));
    expect(await c.walletDe(idHash("zzz"))).to.equal(nueva);
    expect(await c.identidadDe(nueva)).to.equal(idHash("zzz"));
  });
});

describe("Escenario 3 - Deposito inicial de garantia", () => {
  it("registrar + depositar X -> GarantiaDepositada y balance +X", async () => {
    const { c, post } = await loadFixture(baseFixture);
    await expect(c.connect(post).registrarHojaVida(H1)).to.emit(c, "HojaVidaRegistrada").withArgs(1, post.address, H1);
    const tx = c.connect(post).depositarGarantia(1, { value: X });
    await expect(tx).to.emit(c, "GarantiaDepositada").withArgs(1, post.address, X);
    await expect(tx).to.emit(c, "EstadoCambiado").withArgs(1, E.Registrada, E.GarantiaDepositada);
    await expect(tx).to.changeEtherBalance(c, X);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.GarantiaDepositada);
  });
  it("monto distinto revierte MontoIncorrecto", async () => {
    const { c, post } = await loadFixture(baseFixture);
    await c.connect(post).registrarHojaVida(H1);
    await expect(c.connect(post).depositarGarantia(1, { value: T })).to.be.revertedWithCustomError(c, "MontoIncorrecto").withArgs(X, T);
  });
  it("wallet no verificada revierte NoVerificado", async () => {
    const { c } = await loadFixture(baseFixture);
    const extra = (await ethers.getSigners())[15];
    await expect(c.connect(extra).registrarHojaVida(H1)).to.be.revertedWithCustomError(c, "NoVerificado");
  });
  it("depositar dos veces revierte EstadoInvalido; hash 0, otros usuarios e id inexistente", async () => {
    const { c, post, intruso } = await loadFixture(hvDepositada);
    await expect(c.connect(post).depositarGarantia(1, { value: X })).to.be.revertedWithCustomError(c, "EstadoInvalido").withArgs(E.GarantiaDepositada);
    await expect(c.connect(post).registrarHojaVida(ethers.ZeroHash)).to.be.revertedWithCustomError(c, "HashInvalido");
    await expect(c.connect(intruso).depositarGarantia(1, { value: X })).to.be.revertedWithCustomError(c, "NoAutorizado");
    await expect(c.connect(post).depositarGarantia(99, { value: X })).to.be.revertedWithCustomError(c, "HojaVidaInexistente");
  });
});

describe("Escenario 4 - Tres garantes", () => {
  it("3 invitaciones + certificar + aval -> Certificada, custodia 2X", async () => {
    const { c, post, g1, g2, g3 } = await loadFixture(hvDepositada);
    for (const g of [g1, g2, g3]) await expect(c.connect(post).invitarGarante(1, g.address)).to.emit(c, "GaranteInvitado").withArgs(1, g.address);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.PendienteAvales);
    let i = 0;
    for (const g of [g1, g2, g3]) {
      await expect(c.connect(g).certificarCompetencias(1, H1, HC)).to.emit(c, "CompetenciasCertificadas").withArgs(1, g.address, H1, HC);
      await expect(c.connect(g).depositarAval(1, { value: T })).to.emit(c, "AvalRegistrado").withArgs(1, g.address, T, ++i);
    }
    const hv = await c.obtenerHojaVida(1);
    expect(hv.estado).to.equal(E.Certificada);
    expect(hv.avalesValidos).to.equal(3);
    expect(await ethers.provider.getBalance(await c.getAddress())).to.equal(X + 3n * T);
    expect(await c.validarCertificacion(1)).to.equal(true);
    const avales = await c.obtenerAvales(1);
    expect(avales.length).to.equal(3);
    expect(avales[0].garante).to.equal(g1.address);
  });
  it("maximo 5 invitados", async () => {
    const { c, post, s, g1, g2, g3, g4 } = await loadFixture(hvDepositada);
    for (const g of [g1, g2, g3, g4, s[1]]) await c.connect(post).invitarGarante(1, g.address);
    await expect(c.connect(post).invitarGarante(1, s[7].address)).to.be.revertedWithCustomError(c, "MaxInvitados");
  });
  it("garante no verificado revierte NoVerificado", async () => {
    const { c, post } = await loadFixture(hvDepositada);
    const extra = (await ethers.getSigners())[15];
    await expect(c.connect(post).invitarGarante(1, extra.address)).to.be.revertedWithCustomError(c, "NoVerificado");
  });
});

describe("Escenario 5 - Solo dos garantes", () => {
  it("queda PendienteAvales, no certifica y no se puede contratar", async () => {
    const { c, post, g1, g2, g3, contratante } = await loadFixture(hvDepositada);
    for (const g of [g1, g2, g3]) await c.connect(post).invitarGarante(1, g.address);
    await avalar(c, 1, g1);
    await avalar(c, 1, g2);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.PendienteAvales);
    expect(await c.validarCertificacion(1)).to.equal(false);
    await c.financiarPoolRecompensas({ value: ethers.parseEther("1") });
    await expect(c.connect(contratante).contratarProfesional(1, DIA)).to.be.revertedWithCustomError(c, "EstadoInvalido").withArgs(E.PendienteAvales);
  });
});

describe("Escenario 6 - Doble aval y garantes invalidos", () => {
  it("rechaza duplicados, postulante, no invitado y sin certificar", async () => {
    const { c, post, g1, g2, intruso, fondo } = await loadFixture(hvDepositada);
    await expect(c.connect(post).invitarGarante(1, post.address)).to.be.revertedWithCustomError(c, "GaranteInvalido");
    await expect(c.connect(post).invitarGarante(1, fondo.address)).to.be.revertedWithCustomError(c, "GaranteInvalido");
    await c.connect(post).invitarGarante(1, g1.address);
    await c.connect(post).invitarGarante(1, g2.address);
    await expect(c.connect(post).invitarGarante(1, g1.address)).to.be.revertedWithCustomError(c, "AvalDuplicado");
    await expect(c.connect(intruso).certificarCompetencias(1, H1, HC)).to.be.revertedWithCustomError(c, "GaranteNoInvitado");
    await expect(c.connect(intruso).depositarAval(1, { value: T })).to.be.revertedWithCustomError(c, "GaranteNoInvitado");
    await expect(c.connect(g1).depositarAval(1, { value: T })).to.be.revertedWithCustomError(c, "SinCertificar");
    await expect(c.connect(g1).certificarCompetencias(1, H2, HC)).to.be.revertedWithCustomError(c, "HashNoCoincide");
    await expect(c.connect(g1).certificarCompetencias(1, H1, ethers.ZeroHash)).to.be.revertedWithCustomError(c, "HashInvalido");
    await c.connect(g1).certificarCompetencias(1, H1, HC);
    await expect(c.connect(g1).certificarCompetencias(1, H1, HC)).to.be.revertedWithCustomError(c, "AvalDuplicado");
    await expect(c.connect(g1).depositarAval(1, { value: X })).to.be.revertedWithCustomError(c, "MontoIncorrecto");
    await c.connect(g1).depositarAval(1, { value: T });
    await expect(c.connect(g1).depositarAval(1, { value: T })).to.be.revertedWithCustomError(c, "AvalDuplicado");
    expect((await c.obtenerHojaVida(1)).avalesValidos).to.equal(1);
  });
  it("un cuarto garante/aval revierte EstadoInvalido (ya Certificada)", async () => {
    const { c, post, g4 } = await loadFixture(hvCertificada);
    await expect(c.connect(post).invitarGarante(1, g4.address)).to.be.revertedWithCustomError(c, "EstadoInvalido").withArgs(E.Certificada);
    await expect(c.connect(g4).depositarAval(1, { value: T })).to.be.revertedWithCustomError(c, "EstadoInvalido");
  });
  it("depositarAval fuera de plazo revierte PlazoVencido", async () => {
    const { c, post, g1 } = await loadFixture(hvDepositada);
    await c.connect(post).invitarGarante(1, g1.address);
    await c.connect(g1).certificarCompetencias(1, H1, HC);
    await time.increase(601);
    await expect(c.connect(g1).depositarAval(1, { value: T })).to.be.revertedWithCustomError(c, "PlazoVencido");
  });
  it("certificar fuera de plazo revierte PlazoVencido", async () => {
    const { c, post, g1 } = await loadFixture(hvDepositada);
    await c.connect(post).invitarGarante(1, g1.address);
    await time.increase(601);
    await expect(c.connect(g1).certificarCompetencias(1, H1, HC)).to.be.revertedWithCustomError(c, "PlazoVencido");
  });
});

describe("Escenario 7 - Modificacion de la hoja de vida", () => {
  it("cambiar hash en Certificada invalida avales y devuelve 0,1 a cada garante", async () => {
    const { c, post, g1, g2, g3 } = await loadFixture(hvCertificada);
    await expect(c.connect(post).actualizarHojaVida(1, H1)).to.be.revertedWithCustomError(c, "HashInvalido");
    await expect(c.connect(post).actualizarHojaVida(1, H2)).to.emit(c, "HojaVidaActualizada").withArgs(1, H1, H2, 2);
    const hv = await c.obtenerHojaVida(1);
    expect(hv.estado).to.equal(E.PendienteAvales);
    expect(hv.version).to.equal(2);
    expect(hv.avalesValidos).to.equal(0);
    expect(await c.validarCertificacion(1)).to.equal(false);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(T);
    expect(hv.deposito).to.equal(X);
    await expect(c.connect(g1).certificarCompetencias(1, H1, HC)).to.be.revertedWithCustomError(c, "HashNoCoincide");
    for (const g of [g1, g2, g3]) await avalar(c, 1, g, H2);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Certificada);
    expect(await c.validarCertificacion(1)).to.equal(true);
  });
  it("solo el postulante actualiza; no en Contratada", async () => {
    const f = await loadFixture(hvContratada);
    await expect(f.c.connect(f.intruso).actualizarHojaVida(1, H2)).to.be.revertedWithCustomError(f.c, "NoAutorizado");
    await expect(f.c.connect(f.post).actualizarHojaVida(1, H2)).to.be.revertedWithCustomError(f.c, "EstadoInvalido");
  });
});

describe("Escenario 8 - Evaluacion satisfactoria", () => {
  it("liquida con recompensa 'al doble' y respeta el invariante", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante } = f;
    await expect(c.connect(contratante).evaluarProfesional(1, R.Satisfactoria))
      .to.emit(c, "EvaluacionRegistrada").withArgs(1, contratante.address, R.Satisfactoria, 0);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Aprobada);
    await c.liberarGarantias(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Liquidada);
    expect(await c.saldos(post.address)).to.equal(X);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(2n * T);
    expect(await c.saldos(contratante.address)).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("2.7"));
    expect(await c.poolReservado()).to.equal(0);
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
    await expect(c.connect(post).retirarFondos()).to.changeEtherBalances([c, post], [-X, X]);
    await expect(c.connect(g1).retirarFondos()).to.emit(c, "FondosRetirados").withArgs(g1.address, 2n * T);
    const r2 = await verificarInvariante(f);
    expect(r2.suma).to.equal(r2.balance);
  });
  it("consultarHistorial devuelve la secuencia en orden", async () => {
    const { c, post, contratante } = await loadFixture(hvContratada);
    await c.connect(contratante).evaluarProfesional(1, R.Satisfactoria);
    await c.liberarGarantias(1);
    const hist = await c.consultarHistorial(1);
    expect(hist.map((x) => Number(x.estado))).to.deep.equal([
      E.Registrada, E.GarantiaDepositada, E.PendienteAvales, E.Certificada, E.Contratada, E.Aprobada, E.Liquidada,
    ]);
    expect(hist[0].actor).to.equal(post.address);
    expect(hist[4].actor).to.equal(contratante.address);
  });
});

describe("Escenario 9 - Evaluacion no apta sin fraude", () => {
  it("devuelve garantias sin recompensa y repone el pool", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante } = f;
    expect(await c.poolReservado()).to.equal(3n * T);
    await c.connect(contratante).evaluarProfesional(1, R.NoApta);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.NoApta);
    await c.liberarGarantias(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Liquidada);
    expect(await c.saldos(post.address)).to.equal(X);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(T);
    expect(await c.poolReservado()).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("3"));
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
});

describe("Escenario 10 - Fraude", () => {
  it("(a) sin impugnacion: penaliza tras la ventana", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante, fondo } = f;
    await expect(c.connect(contratante).evaluarProfesional(1, R.Fraude)).to.be.revertedWithCustomError(c, "MontoIncorrecto");
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.EnEvaluacion);
    await expect(c.ejecutarPenalizacion(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await expect(c.liberarGarantias(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    await time.increase(121);
    const tx = c.ejecutarPenalizacion(1);
    await expect(tx).to.emit(c, "PenalizacionEjecutada").withArgs(1, post.address, X);
    await expect(tx).to.emit(c, "PenalizacionEjecutada").withArgs(1, g1.address, T);
    await expect(tx).to.emit(c, "PenalizacionEjecutada").withArgs(1, g2.address, T);
    await expect(tx).to.emit(c, "PenalizacionEjecutada").withArgs(1, g3.address, T);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Liquidada);
    expect(await c.saldos(fondo.address)).to.equal(2n * X);
    expect(await c.saldos(contratante.address)).to.equal(T);
    expect(await c.saldos(post.address)).to.equal(0);
    expect(await c.poolReservado()).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("3"));
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
    await expect(c.connect(fondo).retirarFondos()).to.changeEtherBalances([c, fondo], [-2n * X, 2n * X]);
  });
  it("(b) con impugnacion y arbitro confirmando: mismo resultado", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, contratante, fondo, arbitro } = f;
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await expect(c.connect(post).impugnarEvaluacion(1, HE)).to.emit(c, "EvaluacionImpugnada").withArgs(1, post.address, HE);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.EnControversia);
    await expect(c.connect(arbitro).resolverControversia(1, true)).to.emit(c, "ControversiaResuelta").withArgs(1, arbitro.address, true);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Fraudulenta);
    await expect(c.ejecutarPenalizacion(1)).to.emit(c, "PenalizacionEjecutada");
    expect(await c.saldos(fondo.address)).to.equal(2n * X);
    expect(await c.saldos(contratante.address)).to.equal(T);
    await expect(c.ejecutarPenalizacion(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
  it("impugnar fuera de ventana, por un tercero o sin evidencia revierte", async () => {
    const { c, post, contratante, intruso } = await loadFixture(hvContratada);
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await expect(c.connect(intruso).impugnarEvaluacion(1, HE)).to.be.revertedWithCustomError(c, "NoAutorizado");
    await expect(c.connect(post).impugnarEvaluacion(1, ethers.ZeroHash)).to.be.revertedWithCustomError(c, "HashInvalido");
    await time.increase(121);
    await expect(c.connect(post).impugnarEvaluacion(1, HE)).to.be.revertedWithCustomError(c, "PlazoVencido");
  });
  it("un garante con aval valido puede impugnar", async () => {
    const { c, g2, contratante } = await loadFixture(hvContratada);
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await expect(c.connect(g2).impugnarEvaluacion(1, HE)).to.emit(c, "EvaluacionImpugnada");
  });
});

describe("Escenario 11 - Retiro y operaciones no autorizadas", () => {
  it("cuenta sin saldo, no-arbitro y admin no mueven fondos", async () => {
    const f = await loadFixture(hvContratada);
    const { c, intruso, deployer, contratante, post } = f;
    await expect(c.connect(intruso).retirarFondos()).to.be.revertedWithCustomError(c, "SinSaldo");
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await c.connect(post).impugnarEvaluacion(1, HE);
    await expect(c.connect(intruso).resolverControversia(1, true)).to.be.revertedWithCustomError(c, "AccessControlUnauthorizedAccount");
    await expect(c.connect(deployer).resolverControversia(1, true)).to.be.revertedWithCustomError(c, "AccessControlUnauthorizedAccount");
    const antes = await ethers.provider.getBalance(await c.getAddress());
    await expect(c.connect(deployer).retirarFondos()).to.be.revertedWithCustomError(c, "SinSaldo");
    await expect(c.connect(deployer).liberarGarantias(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await expect(c.connect(deployer).ejecutarPenalizacion(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    expect(await ethers.provider.getBalance(await c.getAddress())).to.equal(antes);
  });
  it("otro contratante o el postulante en evaluarProfesional revierte NoAutorizado", async () => {
    const { c, g4, post } = await loadFixture(hvContratada);
    await expect(c.connect(g4).evaluarProfesional(1, R.Satisfactoria)).to.be.revertedWithCustomError(c, "NoAutorizado");
    await expect(c.connect(post).evaluarProfesional(1, R.Satisfactoria)).to.be.revertedWithCustomError(c, "NoAutorizado");
  });
  it("evaluar con resultado Ninguno o con ETH en no-fraude revierte", async () => {
    const { c, contratante } = await loadFixture(hvContratada);
    await expect(c.connect(contratante).evaluarProfesional(1, R.Ninguno)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    await expect(c.connect(contratante).evaluarProfesional(1, R.NoApta, { value: 1 })).to.be.revertedWithCustomError(c, "MontoIncorrecto");
  });
});

describe("Escenario 12 - Doble retiro", () => {
  it("segundo retiro y segunda liberacion/penalizacion revierten", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, contratante } = f;
    await c.connect(contratante).evaluarProfesional(1, R.Satisfactoria);
    await c.liberarGarantias(1);
    await expect(c.liberarGarantias(1)).to.be.revertedWithCustomError(c, "EstadoInvalido").withArgs(E.Liquidada);
    await expect(c.ejecutarPenalizacion(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    await c.connect(post).retirarFondos();
    await expect(c.connect(post).retirarFondos()).to.be.revertedWithCustomError(c, "SinSaldo");
  });
});

describe("Escenario 13 - Denuncia falsa", () => {
  it("arbitro rechaza el fraude: Aprobada con denunciaFalsa y saldos de la tabla", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante, arbitro } = f;
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await c.connect(g1).impugnarEvaluacion(1, HE);
    await c.connect(arbitro).resolverControversia(1, false);
    const hv = await c.obtenerHojaVida(1);
    expect(hv.estado).to.equal(E.Aprobada);
    expect(hv.denunciaFalsa).to.equal(true);
    await c.liberarGarantias(1);
    expect(await c.saldos(post.address)).to.equal(X + T);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(2n * T);
    expect(await c.saldos(contratante.address)).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("2.7"));
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
  it("arbitro que es parte revierte ParteInvolucrada", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, contratante, g1, g2 } = f;
    const ROL = await c.ARBITRO_ROLE();
    await c.grantRole(ROL, post.address);
    await c.grantRole(ROL, contratante.address);
    await c.grantRole(ROL, g2.address);
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await c.connect(g1).impugnarEvaluacion(1, HE);
    for (const p of [post, contratante, g2]) {
      await expect(c.connect(p).resolverControversia(1, true)).to.be.revertedWithCustomError(c, "ParteInvolucrada");
    }
  });
});

describe("Escenario 14 - Recompensa mayor al saldo del pool", () => {
  it("pool vacio revierte RecompensaSinFondos; con fondos funciona", async () => {
    const { c, contratante } = await loadFixture(hvCertificada);
    await expect(c.connect(contratante).contratarProfesional(1, DIA))
      .to.be.revertedWithCustomError(c, "RecompensaSinFondos").withArgs(3n * T, 0);
    await c.financiarPoolRecompensas({ value: ethers.parseEther("0.2") });
    await expect(c.connect(contratante).contratarProfesional(1, DIA))
      .to.be.revertedWithCustomError(c, "RecompensaSinFondos").withArgs(3n * T, ethers.parseEther("0.2"));
    await expect(c.financiarPoolRecompensas({ value: T })).to.emit(c, "PoolFinanciado");
    await expect(c.connect(contratante).contratarProfesional(1, DIA)).to.emit(c, "ProfesionalContratado");
    expect(await c.poolReservado()).to.equal(3n * T);
    expect(await c.poolRecompensas()).to.equal(0);
  });
  it("msg.value suficiente en contratar alcanza; financiar con 0 revierte", async () => {
    const { c, contratante } = await loadFixture(hvCertificada);
    await expect(c.financiarPoolRecompensas({ value: 0 })).to.be.revertedWithCustomError(c, "MontoIncorrecto");
    await expect(c.connect(contratante).contratarProfesional(1, DIA, { value: 3n * T }))
      .to.emit(c, "PoolFinanciado").withArgs(contratante.address, 3n * T);
  });
  it("partes involucradas y periodo invalido", async () => {
    const { c, post, g1, fondo, contratante } = await loadFixture(hvCertificada);
    await c.financiarPoolRecompensas({ value: ethers.parseEther("3") });
    await expect(c.connect(post).contratarProfesional(1, DIA)).to.be.revertedWithCustomError(c, "ParteInvolucrada");
    await expect(c.connect(g1).contratarProfesional(1, DIA)).to.be.revertedWithCustomError(c, "ParteInvolucrada");
    await expect(c.connect(fondo).contratarProfesional(1, DIA)).to.be.revertedWithCustomError(c, "NoVerificado");
    await c.registrarIdentidad(fondo.address, idHash("fondo"));
    await expect(c.connect(fondo).contratarProfesional(1, DIA)).to.be.revertedWithCustomError(c, "ParteInvolucrada");
    await expect(c.connect(contratante).contratarProfesional(1, 30)).to.be.revertedWithCustomError(c, "PeriodoInvalido");
    await expect(c.connect(contratante).contratarProfesional(1, 31 * DIA)).to.be.revertedWithCustomError(c, "PeriodoInvalido");
  });
});

describe("Escenario 17 - Vencimiento de plazos", () => {
  it("(a) avales incompletos: reembolsa y cancela tras el plazo", async () => {
    const f = await loadFixture(hvDepositada);
    const { c, post, g1, g2, g3 } = f;
    for (const g of [g1, g2, g3]) await c.connect(post).invitarGarante(1, g.address);
    await avalar(c, 1, g1);
    await avalar(c, 1, g2);
    await expect(c.liberarGarantias(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await time.increase(601);
    await c.liberarGarantias(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Cancelada);
    expect(await c.saldos(post.address)).to.equal(X);
    expect(await c.saldos(g1.address)).to.equal(T);
    expect(await c.saldos(g2.address)).to.equal(T);
    expect(await c.saldos(g3.address)).to.equal(0);
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
  it("(a') solo deposito sin garantes tambien vence", async () => {
    const { c, post } = await loadFixture(hvDepositada);
    await expect(c.liberarGarantias(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await time.increase(601);
    await c.liberarGarantias(1);
    expect(await c.saldos(post.address)).to.equal(X);
  });
  it("(b) contratada sin evaluar: reembolsa sin recompensa y libera reserva", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante } = f;
    await expect(c.liberarGarantias(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await time.increase(DIA + 1);
    await expect(c.connect(contratante).evaluarProfesional(1, R.Satisfactoria)).to.be.revertedWithCustomError(c, "PlazoVencido");
    await c.liberarGarantias(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Liquidada);
    expect(await c.saldos(post.address)).to.equal(X);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(T);
    expect(await c.saldos(contratante.address)).to.equal(0);
    expect(await c.poolReservado()).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("3"));
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
});

describe("Controversia sin resolver (arbitro inactivo)", () => {
  it("vencido el plazo cualquiera liquida devolviendo todo", async () => {
    const f = await loadFixture(hvContratada);
    const { c, post, g1, g2, g3, contratante, arbitro, intruso } = f;
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await c.connect(post).impugnarEvaluacion(1, HE);
    await expect(c.connect(intruso).liberarGarantias(1)).to.be.revertedWithCustomError(c, "PlazoNoVencido");
    await time.increase(7 * DIA + 1);
    await c.connect(intruso).liberarGarantias(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Liquidada);
    expect(await c.saldos(post.address)).to.equal(X);
    for (const g of [g1, g2, g3]) expect(await c.saldos(g.address)).to.equal(T);
    expect(await c.saldos(contratante.address)).to.equal(T);
    expect(await c.poolReservado()).to.equal(0);
    expect(await c.poolRecompensas()).to.equal(ethers.parseEther("3"));
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
    await expect(c.connect(arbitro).resolverControversia(1, true)).to.be.revertedWithCustomError(c, "EstadoInvalido");
  });
  it("el arbitro ya no puede resolver pasado el plazo", async () => {
    const { c, post, contratante, arbitro } = await loadFixture(hvContratada);
    await c.connect(contratante).evaluarProfesional(1, R.Fraude, { value: T });
    await c.connect(post).impugnarEvaluacion(1, HE);
    await time.increase(7 * DIA + 1);
    await expect(c.connect(arbitro).resolverControversia(1, true)).to.be.revertedWithCustomError(c, "PlazoVencido");
  });
});

describe("Cancelacion por el postulante", () => {
  it("reembolsa deposito y avales", async () => {
    const f = await loadFixture(hvDepositada);
    const { c, post, g1, intruso } = f;
    await c.connect(post).invitarGarante(1, g1.address);
    await avalar(c, 1, g1);
    await expect(c.connect(intruso).cancelarHojaVida(1)).to.be.revertedWithCustomError(c, "NoAutorizado");
    await c.connect(post).cancelarHojaVida(1);
    expect((await c.obtenerHojaVida(1)).estado).to.equal(E.Cancelada);
    expect(await c.saldos(post.address)).to.equal(X);
    expect(await c.saldos(g1.address)).to.equal(T);
    await expect(c.connect(post).cancelarHojaVida(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
    const r = await verificarInvariante(f);
    expect(r.suma).to.equal(r.balance);
  });
  it("no se cancela una HV Certificada", async () => {
    const { c, post } = await loadFixture(hvCertificada);
    await expect(c.connect(post).cancelarHojaVida(1)).to.be.revertedWithCustomError(c, "EstadoInvalido");
  });
});

describe("Reentrancy", () => {
  async function conAtacante() {
    const f = await baseFixture();
    const A = await ethers.getContractFactory("AtacanteReentrancy");
    const atacante = await A.deploy(await f.c.getAddress());
    await f.c.registrarIdentidad(await atacante.getAddress(), idHash("atacante"));
    await atacante.registrar(H1);
    await atacante.depositar(1, { value: X });
    await atacante.cancelar(1);
    return { ...f, atacante };
  }
  it("la reentrada en receive() hace revertir el retiro y el saldo no se duplica", async () => {
    const { c, atacante } = await loadFixture(conAtacante);
    const addr = await atacante.getAddress();
    expect(await c.saldos(addr)).to.equal(X);
    await expect(atacante.retirar()).to.be.revertedWithCustomError(c, "TransferenciaFallida");
    expect(await c.saldos(addr)).to.equal(X);
  });
  it("si el atacante silencia el fallo, cobra una sola vez", async () => {
    const { c, atacante } = await loadFixture(conAtacante);
    const addr = await atacante.getAddress();
    await atacante.setSilenciar(true);
    await atacante.retirar();
    expect(await atacante.reentradaFallo()).to.equal(true);
    expect(await ethers.provider.getBalance(addr)).to.equal(X);
    expect(await c.saldos(addr)).to.equal(0);
    expect(await ethers.provider.getBalance(await c.getAddress())).to.equal(0);
  });
});
