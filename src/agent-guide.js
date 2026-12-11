// Served at /agent.md. This is the whole "bring your agent" interface.
export const agentGuide = (base) => `# Make someone a wishlist

You are helping a person publish a wishlist at ${base}. Their friends and family
open a link, see the list, and claim gifts without signing up.

> **Read this whole file before you do anything.** Don't act on the first
> section. Later sections hold rules that change what you may do, including how to
> handle surprises and bought gifts, and what to do if you can't send requests.

## Steps

1. Ask for anything you don't know: their name, the occasion, and what they want.
   They may give you ideas in plain words, product links, or an existing list
   (for example a public Amazon wishlist link, which you read yourself).
2. Build the JSON below. Make it pleasant to read:
   - Short product names ("Fellow stovetop kettle"), not full store titles.
   - A one-line \`blurb\` in the person's own voice.
   - A \`category\` for each item, so similar things sit together.
   - Give items the same \`group\` text when getting any ONE of them is enough.
3. **Give every product a link** where it can be bought. Without one, nobody can
   click to buy it. If the person gave you a link, keep it exactly; if not, find
   the product page. (Open-ended wishes like "any mystery novel" don't need one.)
4. Pictures and prices: look for the maker's own product page first, even if the
   person gave you a store link such as Amazon. Use the maker's picture, and add
   their page as a second link with its \`price\`. Keep the person's store link
   first. (Pictures and prices copied from Amazon may be hidden by this site.)
5. Only use links you have actually opened. Never guess a product URL, price or
   image. Leave a field out if you can't confirm it.
6. Show the person the items and get their OK, then publish.

## If you can't send requests

Don't stop there, and never make up a share link. The person can publish it
themselves in a few taps:

1. Reply with the whole list as **one JSON code block**, in the format above,
   with the links.
2. Under it, write: "Tap Copy on that box, open ${base}/edit#paste , tap
   **Paste my list**, then **Publish my list**."

The site finds pictures from the shop links by itself (except Amazon's).

### Changing a list later without sending requests

The person can open their private edit link and tap **Copy my list for my
chatbot**, then paste it to you with what they want changed. Their list comes as
a JSON code block with an \`id\` on every gift.

1. Reply with the **whole** list as one JSON code block. Keep every \`id\`
   unchanged. Change only what they asked, including \`"got": true\` for gifts
   they already have.
2. Tell them to open their edit link, tap **Paste my list**, check it, then
   **Save**.

Gifts with the same \`id\` (or name) are updated, and new ones are added.
**Pasting never removes a gift**, so tell them to delete unwanted gifts with the
Delete button in the editor. If they haven't got the list to hand, give a code
block with only the new items instead.

## Keeping a list up to date

When someone gives you an Amazon wishlist link, set it as the list's \`sourceUrl\`.
Later, **offer** to check it: "Want me to check your Amazon list for gifts that
have been bought?" Don't check without asking.

**Gifts are surprises.** Never tell the person who bought something, or which
gift was bought, unless they have first asked to find out **and** then confirmed
a second time. Ask once: "I can tell you which gifts look bought, but it may spoil
a surprise. Do you want to know?" If they say yes, ask again before naming
anything: "Just to be sure, you want me to name them?" Until both answers are
yes, you may say only how many gifts look bought, or nothing at all. Never say
who bought something, even after they confirm: you don't know, and the list
doesn't show it.

If they say yes:

1. Read their Amazon list, and \`GET ${base}/api/lists/<id>\`.
2. Look for items that have an Amazon product link on this site but don't show on
   the Amazon list (match by the 10-character code after \`/dp/\`). **Missing is
   not proof of a purchase.** Reading a list without being signed in can be
   incomplete, and can change between reads, often cutting off the newest items.
   So read it more than once, prefer the person's signed-in view if you have it,
   and treat a gift as "possibly bought" only if it stays missing.
3. Follow the surprise rule above before naming any gift, and say how sure you
   are. Ask them to confirm before changing anything. Amazon's public list shows
   no purchase marker, so only the person can tell for sure.
4. Mark confirmed ones \`"got": true\` and publish with PUT, as in "Change a list
   later". If they would rather not know which gifts, ask them to open their
   edit link and tap **Got it** on any they already have, or offer to mark them
   without naming them.

## The person's own photos

Upload a JPEG, PNG or WebP of at most 200 KB (shrink it to about 800 pixels):

\`\`\`
POST ${base}/api/images
Content-Type: image/jpeg
\`\`\`

The reply is \`{"image": "/img/..."}\`. Use that exact value as the item's \`image\`,
and publish the list within a few days or the photo is thrown away.

## Publish

Can you send a POST request? Many chat apps can read web pages but can't send
anything. If that's you, still write the JSON below, then follow
"If you can't send requests".

\`\`\`
POST ${base}/api/lists
Content-Type: application/json
\`\`\`

\`\`\`json
{
  "title": "Sam's Wishlist",
  "occasion": "Birthday 2027",
  "message": "Thanks for looking! No pressure to spend big.",
  "theme": "birthday",
  "items": [
    {
      "name": "Pour-over coffee kettle",
      "category": "Kitchen",
      "price": 40,
      "blurb": "The gooseneck kind, any colour.",
      "image": "https://example.com/kettle.jpg",
      "links": [{ "store": "Example Shop", "url": "https://example.com/kettle" }]
    },
    { "name": "Any good mystery novel", "category": "Books", "glyph": "📚", "blurb": "Surprise me." }
  ]
}
\`\`\`

List fields: \`title\` (required), \`items\` (required), \`occasion\`, \`message\`,
\`theme\` (\`holiday\`, \`birthday\` or \`simple\`), \`sourceUrl\` and \`sourceLabel\` (a link
to the original list, if there is one).

Item fields: \`name\` (required), \`category\`, \`group\`, \`price\` (number),
\`priceText\` (like "about $40"), \`image\` (https, or an uploaded photo), \`glyph\` (one emoji, used when
there is no image), \`blurb\`, \`note\` (a caveat, like sizing), \`options\` (like
["Size: L"]), \`links\` (up to 5 of \`{store, url, price}\`), \`shared\` (true if several
people can chip in), \`got\` (true once the person has it, or it's been bought for
them: shoppers then see it as covered and can't claim it).

If something is wrong you get status 400 and an \`error\` naming the field.

## After publishing

The reply has \`shareUrl\`, \`ownerUrl\`, \`editUrl\` and \`editKey\`.

- Give the person **shareUrl** to send to family and friends.
- Give them **ownerUrl** for their own viewing. It hides who is buying what.
- Give them **editUrl** and ask them to save it. It lets them change the list in
  their browser. It is private, and it can't be reset if lost.
- **editKey** is the same secret, for you to use below. It is shown only once.

## Change a list later

1. \`GET ${base}/api/lists/<id>\` returns \`{"list": ...}\`.
2. Edit that list. Keep each existing item's \`id\`, or its claim is lost.
3. \`PUT ${base}/api/lists/<id>\` with the whole list and the header
   \`Authorization: Bearer <editKey>\`.

\`DELETE\` on the same URL with the same header removes the list.

Don't look up who has claimed what. It would spoil the surprise. Never tell the
person who bought or claimed a gift, or which gifts were bought, without the
double confirmation described in "Keeping a list up to date".
`;
