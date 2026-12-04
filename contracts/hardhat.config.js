require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const hardhatNet = {};
if (process.env.HARDHAT_MINING_INTERVAL) {
  hardhatNet.mining = { auto: true, interval: Number(process.env.HARDHAT_MINING_INTERVAL) };
}

const networks = {
  hardhat: hardhatNet,
  localhost: { url: "http://127.0.0.1:8545" },
};

if (process.env.SEPOLIA_RPC_URL && process.env.DEPLOYER_PRIVATE_KEY) {
  networks.sepolia = {
    url: process.env.SEPOLIA_RPC_URL,
    accounts: [process.env.DEPLOYER_PRIVATE_KEY],
  };
}

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
  networks,
  etherscan: { apiKey: process.env.ETHERSCAN_API_KEY || "" },
};
