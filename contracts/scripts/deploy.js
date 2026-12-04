const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const { ethers } = hre;

function env(nombre) {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre} (ver contracts/.env.example).`);
  return v;
}

async function main() {
  const red = hre.network.name;
  const esLocal = red === "localhost" || red === "hardhat";
  const [deployer, arbitroS, fondoS] = await ethers.getSigners();
  if (!deployer) {
    throw new Error("No hay cuenta de despliegue: define DEPLOYER_PRIVATE_KEY y SEPOLIA_RPC_URL en contracts/.env.");
  }

  let p;
  if (esLocal) {
    p = {
      arbitro: arbitroS.address,
      fondoCompensacion: fondoS.address,
      verificador: deployer.address,
      montoGarantia: ethers.parseEther("0.3"),
      plazoAvales: 600,
      ventanaImpugnacion: 120,
      plazoEvaluacionMin: 60,
      plazoEvaluacionMax: 2592000,
    };
  } else {
    p = {
      arbitro: env("ARBITRO_ADDRESS"),
      fondoCompensacion: env("FONDO_COMPENSACION_ADDRESS"),
      verificador: env("VERIFICADOR_ADDRESS"),
      montoGarantia: ethers.parseEther(process.env.MONTO_GARANTIA_ETH || "0.03"),
      plazoAvales: Number(env("PLAZO_AVALES_S")),
      ventanaImpugnacion: Number(env("VENTANA_IMPUGNACION_S")),
      plazoEvaluacionMin: 60,
      plazoEvaluacionMax: 2592000,
    };
  }

  const args = [
    p.arbitro, p.fondoCompensacion, p.verificador, p.montoGarantia,
    p.plazoAvales, p.ventanaImpugnacion, p.plazoEvaluacionMin, p.plazoEvaluacionMax,
  ];
  const Factory = await ethers.getContractFactory("HojasDeVida");
  const contrato = await Factory.deploy(...args);
  const receipt = await contrato.deploymentTransaction().wait();
  const address = await contrato.getAddress();
  console.log(`HojasDeVida desplegado en ${address} (red ${red}, bloque ${receipt.blockNumber})`);

  if (esLocal) {
    const tx = await contrato.connect(deployer).financiarPoolRecompensas({ value: ethers.parseEther("3") });
    await tx.wait();
    console.log("Pool de recompensas financiado con 3 ETH");
  }

  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const artefacto = await hre.artifacts.readArtifact("HojasDeVida");
  const salida = {
    network: red === "hardhat" ? "localhost" : red,
    chainId,
    address,
    deployBlock: receipt.blockNumber,
    params: {
      arbitro: p.arbitro,
      fondoCompensacion: p.fondoCompensacion,
      verificador: p.verificador,
      montoGarantia: p.montoGarantia.toString(),
      plazoAvales: p.plazoAvales,
      ventanaImpugnacion: p.ventanaImpugnacion,
      plazoEvaluacionMin: p.plazoEvaluacionMin,
      plazoEvaluacionMax: p.plazoEvaluacionMax,
      montoAval: (await contrato.montoAval()).toString(),
      fianzaDenuncia: (await contrato.fianzaDenuncia()).toString(),
      recompensaPorGarante: (await contrato.recompensaPorGarante()).toString(),
    },
    abi: artefacto.abi,
  };
  const dir = path.join(__dirname, "..", "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, `${salida.network}.json`);
  fs.writeFileSync(archivo, JSON.stringify(salida, null, 2));
  console.log(`Artefacto escrito en ${archivo}`);

  if (!esLocal) {
    const argsTxt = args.map((a) => `"${a.toString()}"`).join(" ");
    console.log(`Verificar: npx hardhat verify --network ${red} ${address} ${argsTxt}`);
  }
}

main().catch((e) => {
  console.error("Error en el deploy:", e.message);
  process.exit(1);
});
