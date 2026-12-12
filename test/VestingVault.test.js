
const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("VestingVault", function () {
  let token, vault;
  let owner, alice, bob, stranger;
  let start;

  const AMOUNT = ethers.parseEther("600");
  const DURATION = 1000;
  const CLIFF = 200;

  beforeEach(async function () {
    [owner, alice, bob, stranger] = await ethers.getSigners();

    const Token = await ethers.getContractFactory("TestToken");
    token = await Token.deploy();
    await token.waitForDeployment();

    const Vault = await ethers.getContractFactory("VestingVault");
    vault = await Vault.deploy(await token.getAddress());
    await vault.waitForDeployment();

    await token.transfer(
      await vault.getAddress(),
      ethers.parseEther("1000")
    );

    start = (await time.latest()) + 100;
  });

  async function createSchedule(
    beneficiary = alice.address,
    amount = AMOUNT,
    revocable = true
  ) {
    await vault.createSchedule(
      beneficiary,
      amount,
      start,
      CLIFF,
      DURATION,
      revocable
    );
  }

  it("1. Owner can create a schedule", async function () {
    await createSchedule();
    expect(await vault.scheduleCount()).to.equal(1n);
  });

  it("2. Non-owner cannot create schedules", async function () {
    await expect(
      vault.connect(alice).createSchedule(
        alice.address, AMOUNT, start, CLIFF, DURATION, true
      )
    ).to.be.reverted;
  });

  it("3. Rejects zero beneficiary", async function () {
    await expect(
      vault.createSchedule(
        ethers.ZeroAddress, AMOUNT, start, CLIFF, DURATION, true
      )
    ).to.be.revertedWith("zero beneficiary");
  });

  it("4. Rejects zero amount", async function () {
    await expect(
      vault.createSchedule(alice.address, 0, start, CLIFF, DURATION, true)
    ).to.be.revertedWith("zero amount");
  });

  it("5. Rejects invalid cliff", async function () {
    await expect(
      vault.createSchedule(alice.address, AMOUNT, start, 2000, 1000, true)
    ).to.be.revertedWith("cliff exceeds duration");
  });

  it("6. Rejects insufficient funding", async function () {
    await expect(
      vault.createSchedule(
        alice.address,
        ethers.parseEther("2000"),
        start, CLIFF, DURATION, true
      )
    ).to.be.revertedWith("insufficient unallocated tokens");
  });

  it("7. Nothing vests before the cliff", async function () {
    await createSchedule();
    await time.increaseTo(start + CLIFF - 1);
    expect(await vault.vestedAmount(1)).to.equal(0n);
  });

  it("8. Tokens vest linearly after the cliff", async function () {
    await createSchedule();
    await time.increaseTo(start + 500);
    expect(await vault.vestedAmount(1)).to.equal(AMOUNT / 2n);
  });

  it("9. All tokens vest after duration", async function () {
    await createSchedule();
    await time.increaseTo(start + DURATION);
    expect(await vault.vestedAmount(1)).to.equal(AMOUNT);
  });

  it("10. Anyone can release vested tokens to beneficiary", async function () {
    await createSchedule();
    await time.increaseTo(start + DURATION);

    await vault.connect(stranger).release(1);

    expect(await token.balanceOf(alice.address)).to.equal(AMOUNT);
    expect(await vault.releasable(1)).to.equal(0n);
    expect(await vault.totalAllocated()).to.equal(0n);
  });

  it("11. Cannot release twice", async function () {
    await createSchedule();
    await time.increaseTo(start + DURATION);

    await vault.release(1);

    await expect(
      vault.release(1)
    ).to.be.revertedWith("nothing to release");
  });
    
it("12. Owner can revoke a revocable schedule", async function () {
  await createSchedule();
  await time.increaseTo(start + 500);

  const before = await token.balanceOf(owner.address);

  await vault.revoke(1);

  const schedule = await vault.schedules(1);
  expect(schedule.revoked).to.equal(true);

  const elapsed = schedule.revokedAt - BigInt(start);
  const vested = (AMOUNT * elapsed) / BigInt(DURATION);
  const unvested = AMOUNT - vested;

  expect(await token.balanceOf(owner.address)).to.equal(
    before + unvested
    );
  });

  it("13. Cannot revoke a non-revocable schedule", async function () {
    await createSchedule(alice.address, AMOUNT, false);

    await expect(
      vault.revoke(1)
    ).to.be.revertedWith("not revocable");
  });

  it("14. Owner can withdraw unallocated tokens", async function () {
    await createSchedule();

    await vault.withdrawUnallocated(owner.address);

    expect(
      await token.balanceOf(await vault.getAddress())
    ).to.equal(AMOUNT);

    expect(await vault.totalAllocated()).to.equal(AMOUNT);
  });

  it("15. Beneficiary can transfer a schedule", async function () {
    await createSchedule();

    await vault.connect(alice).transferSchedule(1, bob.address);

    const schedule = await vault.schedules(1);

    expect(schedule.beneficiary).to.equal(bob.address);
    expect(await vault.schedulesOf(alice.address)).to.deep.equal([]);
    expect(await vault.schedulesOf(bob.address)).to.deep.equal([1n]);
  });

  it("16. Unlocks the accrued amount exactly at the cliff", async function () {
    await createSchedule();
    await time.increaseTo(start + CLIFF - 1);
    expect(await vault.releasable(1)).to.equal(0n);
    await time.increaseTo(start + CLIFF);
    expect(await vault.releasable(1)).to.equal(AMOUNT * BigInt(CLIFF) / BigInt(DURATION));
  });

  it("17. Handles the last linear second and the end of vesting", async function () {
    await createSchedule(alice.address, 1003n);
    await time.increaseTo(start + DURATION - 1);
    expect(await vault.vestedAmount(1)).to.equal(1001n);
    await time.increaseTo(start + DURATION);
    expect(await vault.vestedAmount(1)).to.equal(1003n);
    await time.increaseTo(start + DURATION + 1);
    expect(await vault.vestedAmount(1)).to.equal(1003n);
  });

  it("18. Handles zero cliff and a cliff equal to duration", async function () {
    await vault.createSchedule(alice.address, 1000n, start, 0, DURATION, true);
    await vault.createSchedule(bob.address, 1000n, start, DURATION, DURATION, true);
    await time.increaseTo(start - 1);
    expect(await vault.vestedAmount(1)).to.equal(0n);
    await time.increaseTo(start);
    expect(await vault.vestedAmount(1)).to.equal(0n);
    await time.increaseTo(start + 1);
    expect(await vault.vestedAmount(1)).to.equal(1n);
    await time.increaseTo(start + DURATION - 1);
    expect(await vault.vestedAmount(2)).to.equal(0n);
    await time.increaseTo(start + DURATION);
    expect(await vault.vestedAmount(2)).to.equal(1000n);
  });

  it("19. Releases only newly vested tokens at successive payouts", async function () {
    await createSchedule();
    let released = 0n;
    for (const elapsed of [CLIFF, 550, DURATION]) {
      const vested = AMOUNT * BigInt(elapsed) / BigInt(DURATION);
      await time.setNextBlockTimestamp(start + elapsed);
      await expect(vault.connect(stranger).release(1))
        .to.emit(vault, "Released").withArgs(1n, alice.address, vested - released);
      released = vested;
      expect(await token.balanceOf(alice.address)).to.equal(released);
      expect((await vault.schedules(1)).released).to.equal(released);
      expect(await vault.totalAllocated()).to.equal(AMOUNT - released);
      expect(await vault.releasable(1)).to.equal(0n);
    }
  });

  it("20. Refunds the full allocation when revoked just before the cliff", async function () {
    await createSchedule();
    const ownerBalance = await token.balanceOf(owner.address);
    await time.setNextBlockTimestamp(start + CLIFF - 1);
    await expect(vault.revoke(1)).to.emit(vault, "Revoked").withArgs(1n, AMOUNT);
    expect(await token.balanceOf(owner.address)).to.equal(ownerBalance + AMOUNT);
    expect(await vault.totalAllocated()).to.equal(0n);
    await time.increaseTo(start + DURATION);
    expect(await vault.vestedAmount(1)).to.equal(0n);
    await expect(vault.release(1)).to.be.revertedWith("nothing to release");
  });

  it("21. Preserves outstanding payouts when revoked after vesting ends", async function () {
    await createSchedule();
    await time.setNextBlockTimestamp(start + 500);
    await vault.release(1);
    const ownerBalance = await token.balanceOf(owner.address);
    await time.setNextBlockTimestamp(start + DURATION + 1);
    await expect(vault.revoke(1)).to.emit(vault, "Revoked").withArgs(1n, 0n);
    expect(await token.balanceOf(owner.address)).to.equal(ownerBalance);
    expect(await vault.totalAllocated()).to.equal(AMOUNT / 2n);
    expect(await vault.releasable(1)).to.equal(AMOUNT / 2n);
    await vault.release(1);
    expect(await token.balanceOf(alice.address)).to.equal(AMOUNT);
    expect(await vault.totalAllocated()).to.equal(0n);
  });

  it("22. Freezes vesting after revocation and preserves the unpaid vested amount", async function () {
    await createSchedule();
    await time.setNextBlockTimestamp(start + CLIFF);
    await vault.release(1);
    await time.setNextBlockTimestamp(start + 500);
    await vault.revoke(1);
    const vested = AMOUNT / 2n;
    const unpaid = vested - AMOUNT * BigInt(CLIFF) / BigInt(DURATION);
    expect(await vault.totalAllocated()).to.equal(unpaid);
    await time.increaseTo(start + DURATION + 1);
    expect(await vault.vestedAmount(1)).to.equal(vested);
    expect(await vault.releasable(1)).to.equal(unpaid);
    await expect(vault.revoke(1)).to.be.revertedWith("already revoked");
    await vault.release(1);
    expect(await token.balanceOf(alice.address)).to.equal(vested);
    expect(await vault.totalAllocated()).to.equal(0n);
  });

  it("23. Enforces owner and current-beneficiary permissions", async function () {
    await createSchedule();
    await expect(vault.connect(alice).revoke(1))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(alice.address);
    await expect(vault.connect(stranger).withdrawUnallocated(stranger.address))
      .to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount").withArgs(stranger.address);
    await expect(vault.withdrawUnallocated(ethers.ZeroAddress))
      .to.be.revertedWith("zero recipient");
    await expect(vault.connect(alice).transferSchedule(1, ethers.ZeroAddress))
      .to.be.revertedWith("zero beneficiary");
    await expect(vault.connect(alice).transferSchedule(1, alice.address))
      .to.be.revertedWith("same beneficiary");
    await vault.withdrawUnallocated(owner.address);
    await expect(vault.withdrawUnallocated(owner.address)).to.be.revertedWith("nothing unallocated");

    for (const call of [
      () => vault.vestedAmount(2),
      () => vault.releasable(2),
      () => vault.release(2),
      () => vault.revoke(2),
      () => vault.transferSchedule(2, bob.address),
    ]) {
      await expect(call()).to.be.revertedWith("unknown schedule");
    }
    await expect(vault.transferSchedule(1, bob.address)).to.be.revertedWith("not beneficiary");
    await vault.connect(alice).transferSchedule(1, bob.address);
    await expect(vault.connect(alice).transferSchedule(1, stranger.address))
      .to.be.revertedWith("not beneficiary");
    await vault.connect(bob).transferSchedule(1, stranger.address);
    expect(await vault.schedulesOf(stranger.address)).to.deep.equal([1n]);
  });

  it("24. Vesting is monotonic over reproducible randomized schedules and times", async function () {
    let seed = 0x83a5f71d;
    function randomBelow(limit) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(seed / 2 ** 32 * limit);
    }

    for (let id = 1; id <= 8; id++) {
      const scheduleStart = (await time.latest()) + 10;
      const duration = 10 + randomBelow(1000);
      const cliff = randomBelow(duration + 1);
      const amount = BigInt(1 + randomBelow(10000));
      await vault.createSchedule(alice.address, amount, scheduleStart, cliff, duration, true);

      const samples = new Set([-1, 0, cliff - 1, cliff, duration - 1, duration, duration + 1]);
      for (let i = 0; i < 12; i++) samples.add(randomBelow(duration + 1));

      let previous = 0n;
      for (const elapsed of [...samples].sort((a, b) => a - b)) {
        await time.increaseTo(scheduleStart + elapsed);
        const vested = await vault.vestedAmount(id);
        expect(vested).to.be.at.least(previous);
        expect(vested).to.be.at.most(amount);
        const expected = elapsed < cliff ? 0n
          : elapsed >= duration ? amount : amount * BigInt(elapsed) / BigInt(duration);
        expect(vested).to.equal(expected);
        previous = vested;
      }
    }
  });

});
