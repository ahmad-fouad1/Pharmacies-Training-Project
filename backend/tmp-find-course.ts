import { prisma } from "./src/lib/prisma";

async function main() {
  const courses = await prisma.course.findMany({
    select: {
      id: true,
      title: true,
      _count: {
        select: { questions: true, assignments: true, learningPathCourses: true },      },
    },
    take: 200,
  });

  const ranked = courses
    .map((c) => ({
      id: c.id,
      title: c.title,
      questions: c._count.questions,
      assignments: c._count.assignments,
      paths: c._count.pathCourses,
    }))
    .sort(
      (a, b) =>
        b.questions + b.paths + b.assignments -
        (a.questions + a.paths + a.assignments),
    );

  console.log(JSON.stringify(ranked.slice(0, 8), null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
