// The only file you need to edit.
globalThis.SMALL_CHANGE_CONFIG = {
  // Your USDT deposit address on BNB Smart Chain (BEP20), from Binance or RedotPay.
  // It starts with 0x. An address starting with T is a different network and will not work.
  address: '0xd1a58f62d1885022facb0ab566e923fd60926585',

  // What people pay, in whole USDT, for each size on the wall.
  // Check the minimum deposit in your app: smaller payments may never reach you.
  sizes: [
    { name: 'Small', dollars: 2, cells: 1 },
    { name: 'Medium', dollars: 10, cells: 2 },
    { name: 'Large', dollars: 50, cells: 3 },
  ],

  // Payments under this are ignored. If you raise your prices later, leave this alone,
  // or drawings people already paid for will disappear from the wall.
  minDollars: 2,

  // How buyers reach you, for example 'Telegram @yourname'. Everyone can see it.
  contact: 'github.com/smallchangewall/smallchangewall.github.io/issues',

  // Transaction ids of drawings you want taken off the wall.
  hidden: [],
};
