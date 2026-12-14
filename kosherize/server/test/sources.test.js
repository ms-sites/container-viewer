import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUrl, detectPlatform, youtubeId, findJsonLdRecipe, jsonLdToSource, metaTags, assertPublicUrl } from '../src/extract/sources.js';

test('finds the link inside share-sheet text', () => {
  assert.equal(findUrl('Look at this! https://vm.tiktok.com/ZMabc/ so good'), 'https://vm.tiktok.com/ZMabc/');
  assert.equal(findUrl('https://youtube.com/shorts/msQfFvDZnFg?is=-mlRDohnxdDOKCCZ'), 'https://youtube.com/shorts/msQfFvDZnFg?is=-mlRDohnxdDOKCCZ');
  assert.equal(findUrl('no link'), null);
});

test('platform and YouTube ids', () => {
  assert.equal(detectPlatform('https://youtube.com/shorts/msQfFvDZnFg?is=x'), 'youtube');
  assert.equal(youtubeId('https://youtube.com/shorts/msQfFvDZnFg?is=-mlRDohnxdDOKCCZ'), 'msQfFvDZnFg');
  assert.equal(youtubeId('https://youtu.be/abcDEF12345'), 'abcDEF12345');
  assert.equal(youtubeId('https://www.youtube.com/watch?v=abcDEF12345&t=3'), 'abcDEF12345');
  assert.equal(detectPlatform('https://www.instagram.com/reel/xyz/'), 'instagram');
  assert.equal(detectPlatform('https://vm.tiktok.com/xyz'), 'tiktok');
  assert.equal(detectPlatform('https://smittenkitchen.com/x'), 'web');
});

test('reads schema.org Recipe JSON-LD inside @graph', () => {
  const html = `<html><head><meta property="og:title" content="Best &amp; Easy"><script type="application/ld+json">
    {"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Recipe","name":"Shakshuka","recipeIngredient":["6 eggs","1 can tomatoes"],
    "recipeInstructions":[{"@type":"HowToStep","text":"Simmer sauce."},{"@type":"HowToSection","itemListElement":[{"@type":"HowToStep","text":"Add eggs."}]}],"recipeYield":["4"]}]}
  </script></head></html>`;
  const r = jsonLdToSource(findJsonLdRecipe(html));
  assert.equal(r.title, 'Shakshuka');
  assert.deepEqual(r.ingredientLines, ['6 eggs', '1 can tomatoes']);
  assert.deepEqual(r.instructionLines, ['Simmer sauce.', 'Add eggs.']);
  assert.equal(metaTags(html)['og:title'], 'Best & Easy');
});

test('refuses private network addresses', async () => {
  await assert.rejects(assertPublicUrl('http://127.0.0.1/admin'));
  await assert.rejects(assertPublicUrl('http://169.254.169.254/latest/meta-data'));
  await assert.rejects(assertPublicUrl('file:///etc/passwd'));
});
