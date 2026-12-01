const assert = require("node:assert/strict");
const hre = require("hardhat");

const { ethers } = hre;

const STATUS = { Active: 0n, SoldOut: 1n, Cancelled: 2n, Expired: 3n };
const FEE_BPS = 250n;
const PRICE = ethers.parseEther("0.1");

async function latestTimestamp() {
  const block = await ethers.provider.getBlock("latest");
  return BigInt(block.timestamp);
}

async function increaseTime(seconds) {
  await hre.network.provider.send("evm_increaseTime", [seconds]);
  await hre.network.provider.send("evm_mine");
}

async function deployFixture() {
  const [owner, seller, buyer, stranger] = await ethers.getSigners();
  const nft = await (await ethers.getContractFactory("NFT721")).deploy("MetaBased", "MB");
  const marketplace = await (await ethers.getContractFactory("Marketplace")).deploy(FEE_BPS);
  await nft.waitForDeployment();
  await marketplace.waitForDeployment();

  await (await nft.connect(seller).mint(seller.address, "ipfs://token-1", 0)).wait();
  await (await nft.connect(seller).approve(await marketplace.getAddress(), 1n)).wait();

  return { owner, seller, buyer, stranger, nft, marketplace };
}

async function listToken(context, expiresAt = 0n) {
  const { seller, nft, marketplace } = context;
  await (
    await marketplace
      .connect(seller)
      .createListing(await nft.getAddress(), 1n, 1n, PRICE, false, expiresAt)
  ).wait();
  return 1n;
}

describe("NFT721", function () {
  it("rejects a mint after the deadline", async function () {
    const [, user] = await ethers.getSigners();
    const nft = await (await ethers.getContractFactory("NFT721")).deploy("MetaBased", "MB");
    const deadline = (await latestTimestamp()) - 1n;
    await assert.rejects(nft.connect(user).mint(user.address, "ipfs://x", deadline), /Mint expired/);
  });

  it("rejects a mint with the wrong fee", async function () {
    const [owner, user] = await ethers.getSigners();
    const nft = await (await ethers.getContractFactory("NFT721")).deploy("MetaBased", "MB");
    await (await nft.connect(owner).setMintFeeWei(1000n)).wait();
    await assert.rejects(nft.connect(user).mint(user.address, "ipfs://x", 0, { value: 1n }), /Invalid mint fee/);
  });
});

describe("Marketplace", function () {
  it("escrows the NFT when a listing is created", async function () {
    const context = await deployFixture();
    await listToken(context);
    assert.equal(await context.nft.ownerOf(1n), await context.marketplace.getAddress());
  });

  it("transfers the NFT, pays the seller and takes the fee on buy", async function () {
    const context = await deployFixture();
    const { seller, buyer, nft, marketplace } = context;
    const listingId = await listToken(context);
    const devWallet = await marketplace.DEV_WALLET();

    const sellerBefore = await ethers.provider.getBalance(seller.address);
    const devBefore = await ethers.provider.getBalance(devWallet);

    await (await marketplace.connect(buyer).buyListing(listingId, 1n, { value: PRICE })).wait();

    const fee = (PRICE * FEE_BPS) / 10000n;
    assert.equal(await nft.ownerOf(1n), buyer.address);
    assert.equal((await ethers.provider.getBalance(seller.address)) - sellerBefore, PRICE - fee);
    assert.equal((await ethers.provider.getBalance(devWallet)) - devBefore, fee);
    assert.equal((await marketplace.listings(listingId)).status, STATUS.SoldOut);
  });

  it("rejects a buy with the wrong payment", async function () {
    const context = await deployFixture();
    const listingId = await listToken(context);
    await assert.rejects(
      context.marketplace.connect(context.buyer).buyListing(listingId, 1n, { value: PRICE - 1n }),
      /InvalidPayment/
    );
  });

  it("only lets the seller or owner cancel, and returns the NFT", async function () {
    const context = await deployFixture();
    const { seller, stranger, nft, marketplace } = context;
    const listingId = await listToken(context);

    await assert.rejects(marketplace.connect(stranger).cancelListing(listingId), /NotSeller/);

    await (await marketplace.connect(seller).cancelListing(listingId)).wait();
    assert.equal(await nft.ownerOf(1n), seller.address);
    assert.equal((await marketplace.listings(listingId)).status, STATUS.Cancelled);
  });

  it("expires a listing after expiresAt and blocks buying", async function () {
    const context = await deployFixture();
    const { seller, buyer, stranger, nft, marketplace } = context;
    const listingId = await listToken(context, (await latestTimestamp()) + 60n);

    await assert.rejects(marketplace.connect(stranger).expireListing(listingId), /ListingNotExpired/);

    await increaseTime(120);

    await assert.rejects(
      marketplace.connect(buyer).buyListing(listingId, 1n, { value: PRICE }),
      /ListingHasExpired/
    );

    await (await marketplace.connect(stranger).expireListing(listingId)).wait();
    assert.equal(await nft.ownerOf(1n), seller.address);
    assert.equal((await marketplace.listings(listingId)).status, STATUS.Expired);
  });
});
