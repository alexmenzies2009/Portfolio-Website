/** How long the longest word of a name is: from that the styles work out how large it can be set with a
    word to a line. */
export const longest = (name: string) => Math.max(...name.replaceAll('|', '').split(/[\s-]+/).map((w) => w.length));
