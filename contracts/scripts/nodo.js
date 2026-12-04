// Nodo local con bloques cada 2 s (el indexador necesita que avancen las confirmaciones).
process.env.HARDHAT_MINING_INTERVAL ??= "2000";
const hre = require("hardhat");
hre.run("node").catch((e) => {
  console.error(e);
  process.exit(1);
});
