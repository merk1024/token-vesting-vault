# Token Vesting Vault

Token Vesting Vault is a Solidity contract that holds one ERC-20 token and manages schedules for multiple beneficiaries. The owner funds the vault and reserves tokens by creating schedules. Anyone can trigger a payout to the current beneficiary. The beneficiary can transfer the schedule and its remaining payout rights to another address.

## Vesting schedule

All timestamps are Unix seconds. All token amounts are integers in the token's smallest unit.

| Effective time | Cumulative vested amount | Example for 600 tokens, a 200-second cliff, and a 1,000-second duration |
| --- | --- | --- |
| Before `start + cliff` | Zero | 0 tokens at `start + 199` |
| At `start + cliff`, when the cliff is shorter than the duration | Accrual from the start becomes available | 120 tokens at `start + 200` |
| After the cliff and before `start + duration` | Linear accrual from the start, rounded down | 300 tokens at `start + 500` |
| At or after `start + duration` | The full allocation | 600 tokens at `start + 1000` |

The effective time `t` is `block.timestamp` on an active schedule and `revokedAt` after revocation.

```text
vested(t) = 0                                      if t < start + cliff
          = total                                  if t >= start + duration
          = floor(total * (t - start) / duration)   otherwise

releasable(t) = vested(t) - released
```

With a zero cliff, linear accrual starts at `start`. When the cliff equals the duration, the full allocation unlocks at the end. Revocation freezes the vested amount at the revocation timestamp, refunds `total - vested(t)` to the owner, and leaves any unpaid vested amount claimable. A revocation after the schedule ends produces a zero refund.

## Run locally

Use Node.js 22 and npm. The lockfile pins the dependencies for Hardhat, OpenZeppelin Contracts, and the coverage tool. Hardhat uses Solidity 0.8.20.

```sh
git clone https://github.com/merk1024/token-vesting-vault.git
cd token-vesting-vault
npm ci
npm run compile
npm test
npm run coverage
```

The coverage task prints a summary and generates an HTML report at `coverage/index.html`. GitHub Actions runs compilation, tests, and coverage on pushes and pull requests, then uploads the coverage reports.

## Security model

| Operation | Authorized caller | Effect |
| --- | --- | --- |
| Create a schedule | Vault owner | Reserves available vault tokens and records the beneficiary and vesting terms. |
| Release vested tokens | Any account | Pays the current beneficiary and reduces the vault's outstanding allocation. |
| Revoke a revocable schedule | Vault owner | Freezes accrual and refunds the unvested portion to the owner. |
| Withdraw surplus | Vault owner | Withdraws only the balance above the outstanding allocation. |
| Transfer a schedule | Current beneficiary | Moves the remaining payout rights and preserves the record of past releases. |

`totalAllocated` tracks the sum of unpaid commitments across schedules, including the unpaid vested portion of revoked schedules. Payouts and refunds update accounting before the ERC-20 transfer. `SafeERC20` handles token transfer return values. The payout, revocation, and surplus withdrawal functions use a reentrancy guard. The linear calculation splits the allocation into a quotient and remainder to avoid intermediate overflow.

## Limitations

- The vault assumes standard ERC-20 transfer and balance behavior. Fee-on-transfer and rebasing tokens can break payout or reserve accounting.
- Vesting uses the timestamp of the block that includes a transaction. Payouts require a transaction, and integer division rounds down to the smallest token unit.
- Listing a beneficiary's schedules returns the full array. Transferring a schedule scans that beneficiary's array, so its gas cost grows with the number of schedules.
- The test suite exercises the vault on the local Hardhat network with a test ERC-20. No external security audit is included.

## Verified results

Locally, Solidity 0.8.20 compiled 12 Solidity files successfully. Both the regular and instrumented test runs passed all 24 tests (15 original and 9 added). The coverage report produced these results:

[Result viedeo]([https://example.com](https://drive.google.com/file/d/17I2-PkaE0NJKC1POvODgDhWeAjpvGdq2/view?usp=drive_link)"Подсказка")

| Scope | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| `VestingVault.sol` | 100% | 88.71% | 100% | 100% |
| All instrumented contracts | 100% | 88.71% | 100% | 100% |
