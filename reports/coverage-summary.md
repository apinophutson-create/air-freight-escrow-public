# Coverage — original V2 suite only (22 tests)
File                  |  % Stmts | % Branch |  % Funcs |  % Lines |Uncovered Lines |
  FreightEscrowV2.sol |    95.38 |    70.41 |       85 |    96.91 |    334,338,346 |

# Coverage — V3 unit suite
File                  |  % Stmts | % Branch |  % Funcs |  % Lines |Uncovered Lines |
  FreightEscrowV3.sol |      100 |    94.87 |      100 |      100 |                |

Uncovered V3 branch arms (unit suite):
- line 204: ) external nonReentrant {
- line 268: require(s.status == ShipmentStatus.PENDING || s.status == ShipmentStatus.AWB_SUBMITTED, "A
- line 280: function attestRCF(string calldata awbNumber) external nonReentrant shipmentExists(awbNumb
- line 304: function confirmByForwarderB(string calldata awbNumber) external nonReentrant shipmentExis
- line 325: function claimTimeout(string calldata awbNumber) external nonReentrant shipmentExists(awbN
- line 342: function withdraw() external nonReentrant {
- line 352: function withdrawFees() external nonReentrant onlyOwner {
- line 401: require(oracleCount < type(uint8).max, "Too many oracles");

# Coverage — V3 unit + invariant suites
File                  |  % Stmts | % Branch |  % Funcs |  % Lines |Uncovered Lines |
  FreightEscrowV3.sol |      100 |    95.51 |      100 |      100 |                |

# Coverage — V2 original suite + V2 regression tests (22 + 12 = 34 tests)
Command: npx hardhat coverage --testfiles "test/{FreightEscrowV2.test.js,v2-findings/*.js}"   (regenerated 2026-11-16)
File                  |  % Stmts | % Branch |  % Funcs |  % Lines |Uncovered Lines |
  FreightEscrowV2.sol |    95.38 |    73.47 |       85 |    96.91 |    334,338,346 |
