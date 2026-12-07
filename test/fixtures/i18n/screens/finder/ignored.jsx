export function IgnoredFixture() {
    console.error(new Error('Console diagnostic only'));
    const ignored = new Error('Ignored developer error'); // i18n-ignore
    return (
        <section title="Developer Mode">
            Developer Mode
            <span>{ignored.message}</span>
        </section>
    );
}
