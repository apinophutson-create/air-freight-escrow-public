// viaIR builds need the Yul optimizer during instrumentation, otherwise "stack too deep".
module.exports = {
  configureYulOptimizer: true,
  skipFiles: ["mocks/", "EscrowVault.sol", "FreightEscrow.sol", "FreightEscrowToken.sol"],
};
